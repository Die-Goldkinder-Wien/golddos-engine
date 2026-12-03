import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Validator } from '../web/vendor/cfworker-json-schema-4.1.7/index.js';
import { attachBridge } from '../dev/bridge.js';
import { fixture, root, runtime, contracts } from './helpers.js';

const schema = JSON.parse(await readFile(new URL('../dev/contracts/preview-v1.json',import.meta.url)));
const validator = new Validator(schema,'2020-12');
test('bridge ignores unpaired senders and reports saved-manifest mismatch without activating', async () => {
  const sessionId=crypto.randomUUID(), origin='http://localhost:8000', replies=[];
  const channel={postMessage:m=>replies.push(m),close(){}}, engine=runtime(fixture(),{mode:'development'});
  const stop=attachBridge({channel,origin,sessionId,engine,catalogue:contracts.catalogue,
    validate:m=>validator.validate(m).valid,revisionRoot:()=>root});
  const msg={type:'request',sessionId,requestId:'select',protocolVersion:1,operation:'selectContext',
    payload:{expectedRunningRevision:null,requestedRevision:'r2',chapter:'chapter:one',profile:'profile:fresh'}};
  await channel.onmessage({data:msg,origin:'http://localhost:8001'});
  await channel.onmessage({data:{...msg,sessionId:crypto.randomUUID()},origin});
  assert.equal(replies.length,0);
  await channel.onmessage({data:msg,origin});
  assert.equal(replies[0].diagnostic.code,'REVISION.MISMATCH'); assert.equal(replies[0].runningRevision,null);
  await channel.onmessage({data:{...msg,payload:{...msg.payload,requestedRevision:'r1'}},origin});
  assert.equal(replies[1].diagnostic.code,'REQUEST.REUSED'); assert.equal(engine.status().context,null);
  stop(); assert.equal(channel.onmessage,null);
});
