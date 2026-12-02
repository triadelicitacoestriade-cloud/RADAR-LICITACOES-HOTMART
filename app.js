'use strict';
const $ = id => document.getElementById(id);
const esc = x => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = x => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const money = n => Number(n)>0 ? Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}) : 'Não informado';
const date = s => s ? new Date(s).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}) : 'Não informada';
// O horário exibido vem do campo de encerramento das propostas do PNCP.
const words = s => s.split(',').map(x=>norm(x.trim())).filter(Boolean);
// Frases entre aspas preservam a expressão completa; palavras isoladas exigem limites de palavra.
const matchesTerm = (text, term) => {
  const content=norm(text),needle=norm(term).trim();
  if(!needle)return false;
  const pattern=needle.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  return new RegExp('(^|[^a-z0-9])'+pattern+'(?=$|[^a-z0-9])','i').test(content);
};
const any = (text,list) => list.some(x=>matchesTerm(text,x));
const matchTerms = text => (filters?.terms||[]).filter(t=>matchesTerm(text,t));
const highlight = text => {
  const v=String(text??'');
  const terms=[...(filters?.terms||[])].sort((a,b)=>b.length-a.length);
  if(!terms.length)return esc(v);
  const ranges=[];
  for(const term of terms){
    const cleaned=norm(v); let from=0;
    while(from<cleaned.length){
      const at=cleaned.indexOf(term,from);if(at<0)break;
      const before=at===0||!/[a-z0-9]/.test(cleaned[at-1]);
      const after=at+term.length===cleaned.length||!/[a-z0-9]/.test(cleaned[at+term.length]);
      if(before&&after&&!ranges.some(([a,b])=>at<b&&at+term.length>a))ranges.push([at,at+term.length]);
      from=at+term.length;
    }
  }
  let output='',last=0;
  for(const [a,b] of ranges.sort((x,y)=>x[0]-y[0])){output+=esc(v.slice(last,a))+'<mark>'+esc(v.slice(a,b))+'</mark>';last=b;}
  return output+esc(v.slice(last));
};
const deadlineBadge = c => {
 const raw=String(c.dataEncerramentoProposta||'');const m=raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
 if(!m)return {day:'--',month:'DATA',year:'--'};
 const months=['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
 return {day:m[3],month:months[Number(m[2])-1]||'---',year:m[1]};
};
const itemRows = (c,print=false) => (c.matches||[]).map(i=>`<li><span class="item-number">Item ${esc(i.numeroItem)}</span><span>${print?esc(i.descricao):highlight(i.descricao)}</span>${!print&&matchTerms(i.descricao).length?`<small>Encontrado por: ${esc(matchTerms(i.descricao).join(', '))}</small>`:''}</li>`).join('');
const pncp = c => `https://pncp.gov.br/app/editais/${c.orgaoEntidade.cnpj}/${c.anoCompra}/${c.sequencialCompra}`;
const cancelled = c => /anulad|revogad|cancelad/.test(norm(c.situacaoCompraNome || c.situacaoCompraItemNome));
const platformRules = [
 ['Compras.gov.br',/compras\.gov\.br|comprasnet|compras governamentais/i],
 ['Portal de Compras Públicas',/portaldecompraspublicas\.com\.br|portal de compras publicas/i],
 ['BLL Compras',/bllcompras\.com|bll compras|bolsa de licitacoes e leiloes/i],
 ['BNC',/bnc\.org\.br|bolsa nacional de compras|\bBNC\b/i],
 ['Licitanet',/licitanet\.com\.br|\blicitanet\b/i],
 ['BBMNET',/bbmnet\.com\.br|\bbmnet\b/i],
 ['Licitações-e',/licitacoes-e\.com\.br|licitacoes-e/i],
 ['Licitar Digital',/licitardigital\.com\.br|licitar digital/i],
 ['Compras BR',/comprasbr\.com\.br|compras br/i]
];
function platform(c){
  // Não supor plataforma pelo nome do órgão ou modalidade.
  const fields=[c.linkSistemaOrigem,c.urlSistemaOrigem,c.sistemaOrigem,c.linkEdital,c.informacaoComplementar,c.objetoCompra].filter(x=>typeof x==='string');
  const raw=fields.join(' | ');
  const hits=platformRules.filter(([name,re])=>re.test(norm(raw).replaceAll('ç','c')));
  return hits.length===1?hits[0][0]:'Não identificada';
}

let rows=[],page=0,total=0,analysed=0,failures=0,busy=false,controller,filters,cache=new Map(),processed=new Set(),phase="ready";
'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ').forEach(uf=>$('uf').add(new Option(uf,uf)));
$('uf').value='RJ';
async function loadMunicipalities(){
  const uf=$('uf').value;const list=$('cities');list.replaceChildren();
  if(!uf)return;
  try{
    const r=await fetch('https://servicodados.ibge.gov.br/api/v1/localidades/estados/'+encodeURIComponent(uf)+'/municipios');
    if(!r.ok)throw new Error('IBGE indisponível');
    const data=await r.json();if(uf!==$('uf').value)return;
    const frag=document.createDocumentFragment();
    data.forEach(c=>{const o=document.createElement('option');o.value=c.nome;frag.append(o)});list.append(frag);
  }catch{ /* Município ainda pode ser digitado normalmente. */ }
}
$('uf').addEventListener('change',()=>{$('city').value='';loadMunicipalities();});loadMunicipalities();
const initialDate=new Date(); initialDate.setDate(initialDate.getDate()+30);
$('until').value=[initialDate.getFullYear(),String(initialDate.getMonth()+1).padStart(2,'0'),String(initialDate.getDate()).padStart(2,'0')].join('-');
$('theme').onclick=()=>{document.body.classList.toggle('light');$('theme').textContent=document.body.classList.contains('light')?'Tema escuro':'Tema claro';};
let searchId;
async function api(params,signal){
  if(searchId) params = {...params,pesquisa:searchId};
  for(let attempt=0;attempt<2;attempt++){
    try{const r=await fetch('/api/pncp?'+new URLSearchParams(params),{signal,headers:{Authorization:'Bearer '+(await window.radarAuth.token())}});const d=await r.json();if(!r.ok)throw new Error(d.error || 'Não foi possível consultar o PNCP.');return d;}
    catch(e){if(signal?.aborted || attempt===1)throw e;await new Promise(r=>setTimeout(r,300));}
  }
}
async function items(c,signal){
  const key=c.numeroControlePNCP;
  if(cache.has(key)&&cache.get(key).expires>Date.now())return cache.get(key).data;
  const all=[];
  for(let p=1;p<=100;p++){
    const d=await api({tipo:'itens',cnpj:c.orgaoEntidade.cnpj,ano:c.anoCompra,sequencial:c.sequencialCompra,pagina:p,...(c.provaPesquisa?{prova:c.provaPesquisa}:{})},signal);
    if(!Array.isArray(d))throw new Error('Resposta inesperada dos itens.');
    all.push(...d);
    if(d.length<50){if(cache.size>=2000)cache.delete(cache.keys().next().value);cache.set(key,{data:all,expires:Date.now()+300000});return all;}
  }
  throw new Error('A contratação possui muitos itens. Consulte todos no PNCP.');
}
function ordered(){return [...rows].sort((a,b)=>$('sort').value==='value'?Number(b.valorTotalEstimado||0)-Number(a.valorTotalEstimado||0):$('sort').value==='org'?a.orgaoEntidade.razaoSocial.localeCompare(b.orgaoEntidade.razaoSocial):String(a.dataEncerramentoProposta||'9999').localeCompare(String(b.dataEncerramentoProposta||'9999')));}
function render(){
  $('count').textContent=rows.length;$('analysed').textContent=analysed;
  $('orgs').textContent=new Set(rows.map(c=>c.orgaoEntidade.cnpj)).size;
  $('amount').textContent=rows.length?money(rows.reduce((s,c)=>s+Number(c.valorTotalEstimado||0),0)):'—';
  $('csv').disabled=$('pdf').disabled=busy||!rows.length;
  $('results').innerHTML=rows.length?ordered().map(c=>`<article class="card"><div class="card-head"><div class="deadline-date"><b>${deadlineBadge(c).day}</b><span>${deadlineBadge(c).month}</span><small>${deadlineBadge(c).year}</small></div><h3>${esc(c.orgaoEntidade.razaoSocial)}</h3><span class="badge">${esc(c.modalidadeNome)}</span></div><div class="meta"><span>${esc(c.unidadeOrgao?.municipioNome)} / ${esc(c.unidadeOrgao?.ufSigla)}</span><span>Nº ${esc(c.numeroCompra)} / ${esc(c.anoCompra)}</span><span>${esc(c.numeroControlePNCP)}</span></div><p class="object">${esc(c.objetoCompra)}</p><div class="meta"><span>Data de encerramento das propostas: <strong>${esc(date(c.dataEncerramentoProposta))}</strong></span><span>Total estimado: <strong>${esc(money(c.valorTotalEstimado))}</strong></span><span>Disputa: ${esc(c.modoDisputaNome)}</span><span>Plataforma: <strong class="platform-tag">${esc(platform(c))}</strong></span></div>${c.matches?.length?`<div class="match"><strong>Itens correspondentes (${c.matches.length})</strong><ul class="item-matches">${itemRows(c)}</ul></div>`:''}<div class="card-actions"><a href="${pncp(c)}" target="_blank" rel="noopener noreferrer">Edital e anexos no PNCP</a><button class="secondary" data-items="${esc(c.numeroControlePNCP)}">Ver itens</button></div></article>`).join(''):'<div class="empty">Nenhuma oportunidade encontrada nas contratações consultadas.</div>';
}
let trialKey=null, trialUsed=false, trialViewVersion=0;
window.radarTrialView=(account,used)=>{
  const key=account ? 'radar-free-report-v1:'+account : null;
  if (key===trialKey && used===trialUsed && !used) return;
  if (key!==trialKey || used!==trialUsed) {
    trialViewVersion++;
    controller?.abort();
    rows=[];page=0;total=0;analysed=0;failures=0;phase='ready';filters=null;searchId=null;
    processed.clear();cache.clear();
    $('status').textContent='Escolha os filtros e inicie a pesquisa.';
    $('progress').hidden=true;
    $('more').hidden=true;
  }
  trialKey=key;
  trialUsed=used;
  $('search').hidden=used;
  $('submit').disabled=busy||used;
  $('trial-used').hidden=!used;
  if (used) {
    let saved;
    try { saved=key && JSON.parse(localStorage.getItem(key)); } catch {}
    if (saved) {
      ({rows,page,total,analysed,failures,phase,filters,searchId}=saved);
      $('status').textContent=summary();
    } else {
      $('status').textContent='Não há um relatório salvo neste navegador para esta conta.';
    }
  }
  render();
};
function summary(){
  const complete=phase==='completed'&&!failures;
  return `${complete?'Pesquisa concluída':'Pesquisa parcial'} · ${analysed} contratações consultadas · ${rows.length} encontradas · ${page} de ${total||0} páginas concluídas.${failures?` Atenção: ${failures} consultas de itens falharam; a pesquisa está incompleta. Faça uma nova busca para tentar novamente.`:''}`;
}
async function inspectPurchase(c,signal){
  const key=c.numeroControlePNCP;
  if(processed.has(key))return;
  const finish=()=>{processed.add(key);analysed++;};
  if((filters.hide&&cancelled(c))||(filters.city&&norm(c.unidadeOrgao?.municipioNome)!==filters.city)||(filters.platform&&platform(c)!==filters.platform)){finish();return;}
  const objectMatch=(!filters.terms.length||any(c.objetoCompra,filters.terms))&&!any(c.objetoCompra,filters.excluded);
  let matched=objectMatch;
  const needItems=!!filters.nature || !!filters.scan;
  c.matches=[];
  if(needItems){
    try{
      const its=await items(c,signal);
      const eligible=its.filter(i=>(!filters.hide||!cancelled(i))&&(!filters.nature||i.materialOuServico===filters.nature)&&!any(i.descricao,filters.excluded));
      c.matches=eligible.filter(i=>!filters.terms.length||any(i.descricao,filters.terms));
      // Filtro de natureza exige item efetivamente elegível e correspondente.
      matched=filters.nature ? c.matches.length>0 : objectMatch||c.matches.length>0;
    }catch(e){if(signal?.aborted)throw e;failures++;c.itemsFailure=true;
      matched=filters.nature?false:objectMatch;
    }
  }
  if(signal?.aborted)throw new DOMException('Interrompido','AbortError');
  if(matched&&!rows.some(r=>r.numeroControlePNCP===key))rows.push(c);
  finish();
}

async function load(){
  if(busy||trialUsed)return;
  const viewVersion=trialViewVersion;
  busy=true;phase='running';controller=new AbortController();const signal=controller.signal;
  $('submit').disabled=true;$('stop').hidden=false;$('more').hidden=true;$('progress').hidden=false;render();
  try{
    do{
      const next=page+1;
      $('status').textContent=`Consultando página ${next}${total?' de '+total:''} · ${analysed} contratações consultadas · ${rows.length} encontradas…`;
      const d=await api({dataFinal:filters.until.replaceAll('-',''),uf:filters.uf,modalidade:filters.modality,pagina:next},signal);
      if(!Array.isArray(d.data))throw new Error('Resposta inesperada da pesquisa.');
      total=Math.max(next,Number(d.totalPaginas)||next);$('progress').max=total;
      for(let offset=0;offset<d.data.length;offset+=6){
        if(signal.aborted)throw new DOMException('Interrompido','AbortError');
        const outcomes=await Promise.allSettled(d.data.slice(offset,offset+6).map(c=>inspectPurchase(c,signal)));
        const error=outcomes.find(r=>r.status==='rejected');if(error)throw error.reason;
        render();$('status').textContent=`Consultando página ${next} de ${total} · ${analysed} contratações consultadas · ${rows.length} encontradas…`;
      }
      if(signal.aborted)throw new DOMException('Interrompido','AbortError');
      page=next;$('progress').value=page;
    }while(page<total);
    phase='completed';$('status').textContent=summary();
  }catch(e){if(viewVersion!==trialViewVersion)return;phase=signal.aborted?'stopped':'error';$('status').textContent=(signal.aborted?'Pesquisa interrompida. ':e.message+' ')+summary()+' Clique em Continuar pesquisa para retomar.';}
  finally{
    busy=false;$('submit').disabled=false;$('stop').hidden=true;
    if(viewVersion===trialViewVersion) {
      $('more').hidden=phase==='completed';
      if(trialKey && page>0) {
        try {
          localStorage.setItem(trialKey, JSON.stringify({rows,page,total,analysed,failures,phase,filters,searchId}));
        } catch {
          $('status').textContent+=' O relatório não pôde ser salvo neste navegador. Exporte antes de sair.';
        }
        if(phase==='completed') {
          trialUsed=true;
          $('search').hidden=true;
          $('submit').disabled=true;
          $('trial-used').hidden=false;
          $('account-info').textContent='Pesquisa gratuita utilizada';
        }
      }
    }
    render();
  }
}
$('search').onsubmit=e=>{e.preventDefault();if(busy||trialUsed)return;searchId=crypto.randomUUID();filters={terms:words($('terms').value),excluded:words($('excluded').value),city:norm($('city').value.trim()),uf:$('uf').value,modality:$('modality').value,until:$('until').value,platform:$('platform').value,nature:$('nature').value,scan:$('scan').checked,hide:$('hide').checked};rows=[];page=0;total=0;analysed=0;failures=0;processed.clear();phase='ready';$('progress').value=0;render();load();};
$('stop').onclick=()=>controller?.abort();$('more').onclick=()=>load();$('sort').onchange=render;
$('close').onclick=()=>$('details').close();
$('results').onclick=async e=>{
  const b=e.target.closest('[data-items]');if(!b)return;
  const c=rows.find(c=>c.numeroControlePNCP===b.dataset.items);if(!c)return;
  $('item-list').textContent='Consultando itens…';$('details').showModal();
  try{const list=await items(c);$('item-list').innerHTML=list.length?list.map(i=>`<div class="item"><strong>Item ${esc(i.numeroItem)} · ${esc(i.situacaoCompraItemNome || '')}</strong><p>${esc(i.descricao)}</p><small>Quantidade: ${esc(i.quantidade)} ${esc(i.unidadeMedida)} · Unitário: ${esc(money(i.valorUnitarioEstimado))} · Total: ${esc(money(i.valorTotal))}</small></div>`).join(''):'Não há itens disponíveis nesta consulta.';}catch(e){$('item-list').textContent=e.message;}
};
$('csv').onclick=()=>{
  if(busy||!rows.length)return;
  const clean=x=>{const s=String(x??'');return '"'+(/^[=+@\-\t\r]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';};
  const out=[['Encerramento (DD/MMM)','Órgão','UF','Cidade','Modalidade','Número','Objeto','Data de encerramento das propostas','Valor total estimado','Plataforma','Itens correspondentes','PNCP'],...ordered().map(c=>[`${deadlineBadge(c).day}/${deadlineBadge(c).month}`,c.orgaoEntidade.razaoSocial,c.unidadeOrgao?.ufSigla,c.unidadeOrgao?.municipioNome,c.modalidadeNome,`${c.numeroCompra}/${c.anoCompra}`,c.objetoCompra,date(c.dataEncerramentoProposta),c.valorTotalEstimado,platform(c),(c.matches||[]).map(i=>`${i.numeroItem}: ${i.descricao}`).join(' | '),pncp(c)])];
  const url=URL.createObjectURL(new Blob(['\uFEFF'+out.map(r=>r.map(clean).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Radar_Licitacoes.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('pdf').onclick=()=>{
  if(busy||!rows.length)return;
  const logo=new URL('logo-triade.png',location.href).href;
  const report=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Radar de Licitações - Tríade</title>
  <style>@page{size:A4;margin:14mm 13mm}*{box-sizing:border-box}body{font:11px/1.5 Arial,sans-serif;color:#192d47;margin:0}.hero{background:#0c2340;color:#fff;border-bottom:5px solid #bd964e;padding:15px 18px;display:flex;align-items:center;gap:20px}.hero img{height:86px;width:108px;object-fit:contain;background:white;border-radius:5px}.hero h1{margin:0;font-size:21px;letter-spacing:.5px}.hero p{margin:2px 0;color:#eed4a1}.intro{padding:13px;background:#f7f3e9;border-bottom:1px solid #d7c39a;margin:15px 0 8px}.entry{border:1px solid #ccd5de;border-left:4px solid #bb944e;margin:12px 0;padding:12px 14px;break-inside:auto}.entry-head,.meta,.entry p,.pdf-items li{break-inside:avoid-page}.entry h2{font-size:14px;color:#102a48;margin:3px 0 6px}.entry-head{display:flex;gap:12px;align-items:start}.date-tag{flex:0 0 56px;background:#d7b776;color:#13243a;padding:7px 4px;text-align:center;border-radius:4px;line-height:1.15}.date-tag b{display:block;font-size:21px}.date-tag span,.date-tag small{display:block;font-weight:700;font-size:10px}.pdf-items{padding-left:16px;margin:5px 0 0}.pdf-items li{padding:5px 0;border-bottom:1px solid #e5d9bf;overflow-wrap:anywhere}.pdf-items li:last-child{border-bottom:0}.item-number{font-weight:700;margin-right:6px}.pill{font-size:10px;color:#855d1f;font-weight:bold;text-transform:uppercase}.meta{display:flex;flex-wrap:wrap;gap:6px 15px;margin:7px 0}.object{white-space:pre-wrap;overflow-wrap:anywhere;margin:9px 0}.match{padding:7px;background:#f7f3e9;font-size:10px;overflow-wrap:anywhere}a{color:#195b88}footer{font-size:9px;color:#56657a;border-top:1px solid #ccb17a;padding-top:12px;margin-top:20px}.print{background:#bd964e;padding:9px;margin:10px 0;cursor:pointer}@media print{.print{display:none}.hero{-webkit-print-color-adjust:exact;print-color-adjust:exact}.intro,.match{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body>
  <section class="hero"><img src="${esc(logo)}" alt="Logo da Tríade"><div><h1>RADAR DE LICITAÇÕES — TRÍADE</h1><p>TRÍADE CONSULTORIA | LICITAÇÕES E CONTRATOS PÚBLICOS</p><span>Relatório de oportunidades · ${esc(new Date().toLocaleDateString('pt-BR'))}</span></div></section>
  <div class="intro"><strong>${esc(summary())}</strong><br>Termos: ${esc(filters.terms.join(', ')||'Todos')} · UF: ${esc(filters.uf||'Todas')} · Município: ${esc(filters.city||'Todos')} · Modalidade: ${esc(Array.from($('modality').options).find(option=>option.value===filters.modality)?.text||'Todas')} · Plataforma: ${esc(filters.platform||'Todas')} · Encerramento das propostas até: ${esc(filters.until.split('-').reverse().join('/'))}<br><small>Valores estimados referem-se à contratação completa, não exclusivamente aos itens filtrados. Plataformas não verificadas: Não identificada.</small></div>
  ${ordered().map(c=>`<section class="entry"><div class="entry-head"><div class="date-tag"><b>${deadlineBadge(c).day}</b><span>${deadlineBadge(c).month}</span><small>${deadlineBadge(c).year}</small></div><div><div class="pill">${esc(c.modalidadeNome)} · ${esc(platform(c))}</div><h2>${esc(c.orgaoEntidade.razaoSocial)}</h2></div></div><div class="meta"><span><b>Nº:</b> ${esc(c.numeroCompra)}/${esc(c.anoCompra)}</span><span><b>Local:</b> ${esc(c.unidadeOrgao?.municipioNome)} / ${esc(c.unidadeOrgao?.ufSigla)}</span><span><b>Data de encerramento das propostas:</b> ${esc(date(c.dataEncerramentoProposta))}</span><span><b>Valor total:</b> ${esc(money(c.valorTotalEstimado))}</span><span><b>Disputa:</b> ${esc(c.modoDisputaNome)}</span></div><p class="object"><b>Objeto:</b> ${esc(c.objetoCompra)}</p>${c.matches?.length?`<div class="match"><b>Itens encontrados (${c.matches.length}):</b><ul class="pdf-items">${itemRows(c,true)}</ul></div>`:''}${c.itemsFailure?'<p><b>Atenção:</b> itens não verificados nesta contratação.</p>':''}<p><a href="${esc(pncp(c))}">Consultar edital e anexos no PNCP</a> · Controle: ${esc(c.numeroControlePNCP)}</p></section>`).join('')}
  <footer>Radar de Licitações — Tríade Consultoria · @triade.licitacoes · Fonte: PNCP. Verifique edital e anexos, sessão, vigência, habilitação e disponibilidade antes de participar. Pesquisas parciais ou falhas de itens não garantem cobertura completa.</footer></body></html>`;
  document.getElementById('pdf-report')?.remove();
  const frame=document.createElement('iframe');
  frame.id='pdf-report';
  frame.title='Relatório de oportunidades';
  frame.style.cssText='position:fixed;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
  frame.addEventListener('load',()=>{
    const reportWindow=frame.contentWindow;
    reportWindow.addEventListener('afterprint',()=>frame.remove(),{once:true});
    reportWindow.focus();
    reportWindow.print();
  },{once:true});
  frame.srcdoc=report;
  document.body.append(frame);
  $('status').textContent='Na janela de impressão, escolha Salvar como PDF.';
};
