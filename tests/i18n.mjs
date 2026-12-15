// 2026-12-15 JST · Codex (GPT-6)
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {messages,resolveLanguage,translate} from '../web/i18n.js';

test('locale overrides the browser and accepts regional tags',()=>{
  assert.equal(resolveLanguage('ja','en-US'),'ja');
  assert.equal(resolveLanguage('EN-gb','ja'),'en');
  assert.equal(resolveLanguage('unsupported','ja-JP'),'ja');
  assert.equal(resolveLanguage(null,'fr'),'en');
});

test('catalogs have matching keys and interpolation arguments',()=>{
  const fields=text=>[...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort();
  for(const dict of Object.values(messages)) {
    assert.deepEqual(Object.keys(dict).sort(),Object.keys(messages.en).sort());
    for(const [key,value] of Object.entries(dict)) {
      assert.ok(value.trim(),key);
      assert.deepEqual(fields(value),fields(messages.en[key]),key);
    }
  }
  assert.equal(translate('ja','detail',{string:6,fret:3}),'6弦 · 3フレット');
  assert.equal(translate('en','detail',{string:6,fret:3}),'String 6 · Fret 3');
  assert.throws(()=>translate('en','detail'),/Missing/);
});

test('all HTML translation markers resolve without interpolation',()=>{
  const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
  const keys=[...html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)].map(m=>m[1]);
  assert.ok(keys.length>0);
  for(const key of keys) for(const lang of Object.keys(messages)) assert.ok(translate(lang,key));
});
