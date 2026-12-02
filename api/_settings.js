const { AsyncLocalStorage } = require('node:async_hooks');

const bindings = new AsyncLocalStorage();

function setting(name) {
  return (bindings.getStore() || process.env)[name];
}

module.exports = { setting, withWorkerBindings: (env, callback) => bindings.run(env, callback) };
