/**
 * Comprimir: gzip só em resposta de texto grande, quando o navegador aceita.
 * - Sem "gzip" no Accept-Encoding, o next segue e o corpo passa intacto.
 * - JSON acima de 16 KB sai gzipado, com Vary e sem Content-Length velho.
 * - Corpo pequeno, método HEAD e tipo não-texto passam intactos.
 *   node scripts/test-comprimir.mjs
 */
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { comprimirMiddleware } from '../server/comprimir.mjs';

function fakeRes(headers = {}) {
	const h = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
	return {
		body: null,
		varyValue: null,
		get: (k) => h.get(k.toLowerCase()),
		set: (k, v) => h.set(k.toLowerCase(), v),
		removeHeader: (k) => h.delete(k.toLowerCase()),
		type: () => h.set('content-type', 'application/json'),
		vary(v) { this.varyValue = v; },
		send(b) { this.body = b; return this; },
	};
}

const req = (headers = {}, method = 'GET') => ({ headers, method });
let nextChamado = false;
const next = () => { nextChamado = true; };
const grande = JSON.stringify({ dados: 'x'.repeat(20 * 1024) });

// Sem gzip aceito: não embrulha o send.
nextChamado = false;
let res = fakeRes({ 'Content-Type': 'application/json' });
comprimirMiddleware(req(), res, next);
res.send(grande);
assert.equal(nextChamado, true, 'sem gzip o next é chamado');
assert.equal(res.body, grande, 'sem gzip o corpo passa intacto');
assert.equal(res.get('Content-Encoding'), undefined, 'sem gzip nada é codificado');

// JSON grande com gzip aceito: comprime, marca Vary e tira o Content-Length velho.
res = fakeRes({ 'Content-Type': 'application/json', 'Content-Length': String(grande.length) });
comprimirMiddleware(req({ 'accept-encoding': 'br, gzip' }), res, next);
res.send(grande);
assert.equal(res.get('Content-Encoding'), 'gzip', 'resposta grande é gzipada');
assert.equal(zlib.gunzipSync(res.body).toString(), grande, 'o gzip desfaz no corpo original');
assert.equal(res.get('Content-Length'), undefined, 'Content-Length velho é removido');
assert.equal(res.varyValue, 'Accept-Encoding', 'Vary marca Accept-Encoding');

// Corpo pequeno: passa intacto mesmo com gzip aceito.
res = fakeRes({ 'Content-Type': 'application/json' });
comprimirMiddleware(req({ 'accept-encoding': 'gzip' }), res, next);
res.send('{"ok":true}');
assert.equal(res.body, '{"ok":true}', 'corpo pequeno não é comprimido');
assert.equal(res.get('Content-Encoding'), undefined);

// HEAD e tipo não-texto: passam intactos.
res = fakeRes({ 'Content-Type': 'application/json' });
comprimirMiddleware(req({ 'accept-encoding': 'gzip' }, 'HEAD'), res, next);
res.send(grande);
assert.equal(res.body, grande, 'HEAD não é comprimido');

res = fakeRes({ 'Content-Type': 'image/png' });
comprimirMiddleware(req({ 'accept-encoding': 'gzip' }), res, next);
res.send(grande);
assert.equal(res.body, grande, 'tipo não-texto não é comprimido');

console.log('comprimir: todos os casos passaram');
