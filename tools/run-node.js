// Runs model-generated DIL code in a Node vm context (local CLI only; the extension uses its sandboxed page).
const vm = require('vm');
module.exports = (code, globals) => vm.runInContext(code, vm.createContext({ ...globals }), { timeout: 2000 });
