'use strict';

const { attach } = require('./adapter.cjs');
const { connect } = require('./bridge.cjs');
const pairing = require('./pairing.json');
let active, generation = 0;

async function onLoad() {
  if (active) return;
  const ticket = ++generation;
  const pi = globalThis.pi;
  const caps = await pi.net.getCapabilities();
  if (ticket !== generation) return;
  if (!Array.isArray(caps?.fetchRedirectModes) || !caps.fetchRedirectModes.includes('error')) {
    throw new Error('Desktop Task Pet requires PI net.fetch redirect:error');
  }
  const link = connect('pi', async ({ url, headers, body }) => {
    const response = await pi.net.fetch({ url, method: 'POST', headers, body, timeoutMs: 3000, redirect: 'error' });
    return response.status;
  }, pairing);
  try {
    const detail = pairing.detail === true;
    active = { link, adapter: attach(pi, link, { detail }) };
  } catch (err) {
    await link.close();
    throw err;
  }
}

async function onUnload() {
  generation++;
  const previous = active;
  active = undefined;
  if (!previous) return;
  try { previous.adapter.close(); } finally { await previous.link.close(); }
}

module.exports = { onLoad, onUnload };
