const fs = require('fs'), path = require('path');
// JSON file store: debounced atomic writes (write tmp, then rename).
function createStore(file) {
  let data = { groups: {} };
  if (file && fs.existsSync(file)) { try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {} }
  let timer = null;
  const flush = () => { if (!file) return; clearTimeout(timer); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(data)); fs.renameSync(file + '.tmp', file); };
  return { data, save() { if (file) { clearTimeout(timer); timer = setTimeout(flush, 80); } }, flush };
}
module.exports = { createStore };
