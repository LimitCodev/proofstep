// node tools/validate-manifest.cjs <app dir>   Exit 0 when the manifest is valid apart from the known app.rovo schema gap.
// Needs devDependencies @forge/manifest, yaml and tslib: @forge/manifest uses tslib without declaring it ("Cannot find module 'tslib'").
// Build the UI first: the manifest points to static/app/dist. Tested with 13.11.0: exit 0 on 03-manifest.yml.
const m = require('@forge/manifest'), fs = require('fs'), yaml = require('yaml');
(async () => {
  process.chdir(process.argv[2] || '.');
  const text = fs.readFileSync('manifest.yml', 'utf8');
  let failed = false;
  for (const strip of [false, true]) {
    const y = yaml.parse(text);
    if (strip) delete y.app.rovo;
    let r;
    fs.writeFileSync('manifest.yml', yaml.stringify(y));             // validate() reads the file from disk
    try { r = await m.validate(false); } finally { fs.writeFileSync('manifest.yml', text); }
    const errors = (r.errors || []).map((e) => `${e.level}: ${e.message}`);
    const real = errors.filter((e) => !e.includes("additional property 'rovo'"));
    console.log(strip ? 'without app.rovo' : 'as written', real.length ? 'FAIL' : 'ok', errors);
    failed ||= real.length > 0;
  }
  const { tag, description, keywords } = yaml.parse(text).app.rovo;
  const bad = tag.length > 8 || description.length > 100 || keywords.join('').length > 50;
  console.log('app.rovo limits', bad ? 'FAIL' : 'ok', tag.length, description.length, keywords.join('').length);
  process.exit(failed || bad ? 1 : 0);
})();
