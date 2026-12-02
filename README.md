# Radar de Licitações

Primeira versão para Vercel: contratações com propostas abertas ou futuras no PNCP, pesquisa no objeto e opcionalmente nos itens, filtros de UF/modalidade/cidade, CSV e relatório para salvar em PDF.

## Publicar sem instalar programas

1. Descompacte o ZIP no computador.
2. No GitHub, entre em RADAR-LICITACOES e clique Add file > Upload files.
3. Arraste TODO o conteúdo da pasta radar-licitacoes: index.html, style.css, app.js, vercel.json, README.md e a pasta api. Não envie o ZIP nem a pasta externa inteira. A pasta api deve ser preservada.
4. Confirme em Commit changes.
5. Na Vercel: Add New > Project > importe RADAR-LICITACOES.
6. Framework Preset: Other. Root Directory: raiz (./). Build Command: sem comando. Output Directory: raiz (./). Não há dependências, chave do PNCP ou variáveis de ambiente obrigatórias.
7. Clique Deploy. Teste a pesquisa depois da publicação.

O plano Hobby da Vercel é para uso pessoal e não comercial. Para atividade comercial, utilize um plano compatível.

## Usar

- Pesquisa por palavras separadas por vírgulas: basta uma delas corresponder.
- A busca padrão pesquisa o objeto. Ative a consulta dos itens para encontrar produtos que não aparecem no objeto. Isso pode demorar.
- Cada etapa consulta até 50 contratações do PNCP. Clique Consultar próximas 50 até concluir todas as páginas. Nenhum resultado não significa ausência de oportunidades nas páginas ainda não consultadas.
- A cidade é filtrada nas contratações retornadas da UF; use Consultar próximas para ampliar a cobertura.
- A API utilizada seleciona propostas abertas ou futuras com prazo até a data escolhida. Nesta versão não há pesquisa em contratações encerradas, login, alertas ou favoritos.
- As situações dependem da informação publicada pelo órgão; a ocultação usa o status informado pelo PNCP.
- Gerar PDF abre o relatório. Clique Imprimir / Salvar como PDF e escolha Salvar como PDF. Os links ficam no relatório; sua preservação no PDF depende do navegador.
- O PDF agrupa por licitação, mantém o objeto completo e usa o prazo das propostas. Este prazo não deve ser presumido como data da sessão de disputa: confira no edital.
- O total estimado é da contratação inteira, não somente dos itens encontrados.
- Falhas na consulta dos itens são indicadas. Refaça a pesquisa para tentar novamente. O PNCP pode estar indisponível ou ter informações incompletas.
- A consulta de itens de uma contratação possui limite de 5.000 itens nesta versão. Acima disso, consulte no PNCP.
- O CSV abre no Excel. Não é um arquivo XLSX.
- O repositório privado não torna o site publicado privado: esta versão não tem autenticação e contém apenas dados públicos.

## Estrutura

Frontend em HTML/CSS/JS, sem bibliotecas externas. api/pncp.js é uma função Node da Vercel que consulta exclusivamente endpoints oficiais do PNCP. O endpoint de consultas é paginado. Os itens são consultados por CNPJ, ano e sequencial. Cache de até 120 segundos na Vercel.


## Versão 2.0
- Pesquisa por itens ativada por padrão; município com sugestões IBGE e filtro exato; seleção de plataforma conservadora.
- Plataformas identificadas por menções explícitas nos campos retornados; ausência de identificação é preservada como Não identificada. Isso pode subcontar resultados filtrados por plataforma.
- PDF redesenhado com logotipo Tríade e resultados por contratação.
- Se a API de itens falhar, a pesquisa é explicitamente parcial e deve ser refeita.


## Ajustes V2.2 (teste)
- Data de encerramento das propostas nos cartões da tela e no PDF (DD/MMM/AAAA), em vez de sequência 1,2,3.
- Itens encontrados organizados individualmente, sem corte em 140 caracteres na tela.
- Destaque dos termos que fizeram cada item corresponder à pesquisa.
- Palavras-chave respeitam limites de palavra (e continuam aceitando termos separados por vírgulas); expressões completas podem ser usadas como termo.
- Valor total responsivo, com fonte ajustada para montantes grandes.
- Texto do filtro: 'Data de encerramento das propostas'.
- PDF com caixa de data e lista de itens individuais, mais legível em várias páginas.
- Busca ampla por qualquer termo mantida. Ex.: 'xarope' inclui medicamentos e dietas; use termos específicos para reduzir resultados.
- Não substitua a branch `main` antes de testar no Preview e validar consultas reais.

## Ajuste V2.3 (teste)
- Removido o campo Data da disputa dos cartões e do PDF.
- Exibido Data de encerramento das propostas, com data e horário fornecidos pelo PNCP.
- Cabeçalho CSV ajustado à mesma nomenclatura.
- Descrições repetidas de itens foram mantidas sem alteração.
- Pesquisa, filtros, ordenação e demais recursos preservados.
