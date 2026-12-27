// The slot settings (#draft/slots): how many slots of each kind the Corp and Runner packs have. Unlike the other settings, changes wait for
// Save, as the numbers are wrong while a slot is moved from one kind to another.
import { remembered, TABLE_SIZES } from './choices.js';
import { whatsShort } from './count.js';
import { DEFAULTS } from './config.js';
import { build, modalOf, setHtml } from './page.js';
import { SLOTS } from './pools.js';
import { configFrom, mixOf, mixProblems, PACK_SIZE, sameMix, slotsIn, withMix } from './settings.js';

const SIDES = { corp: 'Corp', runner: 'Runner' };
let edits = null; // { corp, runner }: the mixes on the page while they aren't saved. Kept while the app is open

/** The warning before the page. -> { dialog, open }: the dialog, to put on the form. */
export function slotsWarning() {
  const dialog = build(`<div class="modal" hidden><div class="modal-box narrow dr-warning" role="dialog" aria-modal="true" aria-labelledby="dr-warning-title">
    <button type="button" class="close" data-do="close" aria-label="Close">×</button>
    <h2 id="dr-warning-title"><span class="dr-note" aria-hidden="true">⚠</span> Advanced settings</h2>
    <p>Here you choose how many cards of each kind go in a pack. You get the packs you ask for, but with some choices:</p>
    <ul><li>the app may not find any packs, or</li><li>the decks may not be playable.</li></ul>
    <p>You can always go back to the default.</p>
    <div class="dr-bar"><button type="button" data-do="close">Cancel</button><button type="button" class="primary" data-do="open-slots">Continue</button></div>
  </div></div>`);
  dialog.addEventListener('click', e => { if (e.target.closest('[data-do="open-slots"]')) location.hash = '#draft/slots'; });
  return { dialog, open: modalOf(dialog).open };
}

/** ctx, data: see view.js. -> { node, update } */
export function slotsScreen(ctx, data) {
  const saved = () => { const { config } = configFrom(ctx.draftConfig(), data().facts); return { corp: mixOf(config, 'corp'), runner: mixOf(config, 'runner') }; };
  const same = (a, b) => Object.keys(SIDES).every(side => sameMix(a[side], b[side]));
  const stepper = (what, name) => `<span class="stepper"><button type="button" data-do="step" data-what="${what}" data-by="-1" aria-label="Fewer: ${name}">−</button>
    <span class="n" data-n="${what}"></span><button type="button" data-do="step" data-what="${what}" data-by="1" aria-label="More: ${name}">+</button></span>`;
  const line = (what, color, name, text) => `<li><span class="dr-swatch" ${color ? `style="--sc:${color}"` : ''}></span><span class="dr-what"><b>${name}</b><small class="muted">${text}</small></span>${stepper(what, name)}</li>`;
  const node = build(`<section class="dr-slots">
    <a href="#draft" class="back">← Draft</a>
    <h1>Slot settings</h1>
    <p class="muted">Every square is one card of a ${PACK_SIZE}-card pack. Grids of 9 cards get the same mix, scaled down. Agenda packs don't change.</p>
    <p class="banner" data-part="off">Slots is turned off on the Draft page, so the packs are random cards and this isn't used.</p>
    <div class="dr-sides">${Object.entries(SIDES).map(([side, title]) => `<section class="dr-part" data-side="${side}">
      <div class="dr-bar"><h2>${title} packs</h2><b data-part="total" role="status"></b></div>
      <div class="dr-squares" data-part="squares" role="img"></div>
      <div data-part="problems" role="status"></div>
      <ul>${DEFAULTS.packs[side].slots.map(({ slot }) => line(slot, SLOTS[slot].color, SLOTS[slot].name, SLOTS[slot].takes[side] || SLOTS[slot].takes)).join('')}</ul>
      <ul class="dr-econ">${line('econ', '', 'Economy cards, at least', 'Counted across all kinds, so they have no squares of their own')}</ul>
      <button type="button" data-do="reset">Reset to default</button>
    </section>`).join('')}</div>
    <div class="dr-save"><span role="status" data-part="state"></span><button type="button" data-do="discard">Discard</button><button type="button" class="primary" data-do="save">Save</button></div>
  </section>`);
  const part = (name, side) => (side ? node.querySelector(`[data-side="${side}"]`) : node).querySelector(`[data-part="${name}"]`);
  const now = () => edits || saved();

  function squaresHtml(mix) {
    const all = Object.entries(mix.slots).flatMap(([slot, n]) => Array(n).fill(slot));
    return Array.from({ length: Math.max(PACK_SIZE, all.length) }, (_, i) => all[i]
      ? `<span class="${i < PACK_SIZE ? '' : 'over'}" style="--sc:${SLOTS[all[i]].color}">${SLOTS[all[i]].short}</span>` : '<span class="open"></span>').join('');
  }

  /** What counting says about a side, if the mix itself is fine: { red, yellow }, texts. Only the slots count here, not the copy limits. */
  function counted(side, mix) {
    const { facts } = data(), { config } = configFrom(withMix(null, side, mix), facts);
    const short = request => whatsShort({ config, cards: facts, request }, side)[0];
    const grid = short({ type: 'grid' }), tables = TABLE_SIZES.map(players => [players, short({ type: 'normal', players })]).filter(([, what]) => what);
    if (grid && tables.length === TABLE_SIZES.length) return { red: `There aren't enough ${grid} for any draft with these slots.` };
    const where = [grid && 'grid drafts', tables.length && `normal packs with ${tables[0][0]}${tables.length > 1 ? ' or more' : ''} players`].filter(Boolean);
    return { yellow: where.length ? `There aren't enough ${grid || tables[0][1]} for ${where.join(' and ')} with these slots.` : '' };
  }

  function update() {
    const mixes = now(), before = saved();
    if (edits && same(edits, before)) edits = null;
    let blocked = false;
    for (const side of Object.keys(SIDES)) {
      const mix = mixes[side], n = slotsIn(mix), broken = mixProblems(side, mix), { red, yellow } = broken.length ? {} : counted(side, mix);
      const reds = [...broken, red].filter(Boolean), yellows = [yellow, !mix.econ && 'No economy cards are guaranteed, so players may not be able to afford their cards.'].filter(Boolean);
      blocked ||= reds.length > 0;
      const box = node.querySelector(`[data-side="${side}"]`);
      part('total', side).textContent = `${n} of ${PACK_SIZE}`;
      part('total', side).className = n === PACK_SIZE ? '' : 'dr-bad';
      setHtml(part('squares', side), squaresHtml(mix));
      part('squares', side).setAttribute('aria-label', Object.entries(mix.slots).filter(([, k]) => k).map(([slot, k]) => `${k} ${SLOTS[slot].name}`).join(', '));
      setHtml(part('problems', side), reds.map(t => `<p class="banner print dr-bad">${t}</p>`).join('') + yellows.map(t => `<p class="banner borrow">⚠ ${t}</p>`).join(''));
      for (const el of box.querySelectorAll('[data-n]')) el.textContent = valueOf(mix, el.dataset.n);
      for (const b of box.querySelectorAll('[data-do="step"]')) { const v = valueOf(mix, b.dataset.what) + +b.dataset.by; b.disabled = v < 0 || v > PACK_SIZE; }
      box.querySelector('[data-do="reset"]').disabled = sameMix(mix, mixOf(DEFAULTS, side));
    }
    part('off').hidden = remembered(ctx).slots;
    part('state').textContent = !edits ? 'Saved' : blocked ? 'Can\'t be saved yet' : 'Not saved yet';
    node.querySelector('[data-do="save"]').disabled = !edits || blocked;
    node.querySelector('[data-do="discard"]').disabled = !edits;
  }
  const valueOf = (mix, what) => what === 'econ' ? mix.econ : mix.slots[what];

  const acts = {
    step(b, side) {
      const mixes = now(), mix = mixes[side], { what, by } = b.dataset, v = valueOf(mix, what) + +by;
      edits = { ...mixes, [side]: what === 'econ' ? { ...mix, econ: v } : { ...mix, slots: { ...mix.slots, [what]: v } } };
    },
    reset(b, side) { edits = { ...now(), [side]: mixOf(DEFAULTS, side) }; },
    discard() { edits = null; },
    save() {
      ctx.saveDraftConfig(Object.keys(SIDES).reduce((stored, side) => withMix(stored, side, edits[side]), ctx.draftConfig()));
      edits = null;
      ctx.toast('Slot settings saved.');
    },
  };
  node.addEventListener('click', e => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    acts[b.dataset.do](b, b.closest('[data-side]')?.dataset.side);
    update();
  });
  return { node, update };
}
