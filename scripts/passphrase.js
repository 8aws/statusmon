// Pide la contraseña de la clave sin mostrarla. Sin terminal, lee una línea por
// pregunta de la entrada.
let piped;

function ask(prompt) {
  if (!process.stdin.isTTY) {
    if (!piped) piped = require('fs').readFileSync(0, 'utf8').split('\n');
    return Promise.resolve(piped.shift() || '');
  }
  return new Promise(done => {
    process.stdout.write(prompt);
    let text = '';
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8');
    process.stdin.resume();
    const onData = chunk => {
      for (const c of chunk) {
        if (c === '\u0003') { process.stdout.write('\n'); process.exit(130); }
        if (c === '\r' || c === '\n') {
          process.stdin.off('data', onData);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          return done(text);
        }
        if (c === '\u007f' || c === '\b') text = text.slice(0, -1);
        else if (c >= ' ') text += c;
      }
    };
    process.stdin.on('data', onData);
  });
}

module.exports = ask;
