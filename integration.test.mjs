import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {connect} from 'node:net';
import {runDemo} from './demo.mjs';

for (const detail of [false,true]) {
  test(`load both isolated bundles, real HTTP, PI detail=${detail}`, async()=>{
    const {frames, port, calls, listeners, grants}=await runDemo({detail});
    assert.equal(grants.includes('desktop.control'),detail);
    assert.equal(calls.length>0,detail);
    assert.ok(calls.every(op=>['session/list','agent/getStatus','agent/pendingInteractive'].includes(op)));
    const states=frame=>Object.fromEntries(frame.map(r=>[r.app,r.state]));
    assert.deepEqual(states(frames.start),{pi:'running',dsh:'running'});
    assert.deepEqual(states(frames.wait),{pi:detail?'approval':'running',dsh:'question'});
    assert.deepEqual(states(frames.green),{pi:'completed',dsh:'completed'});
    assert.deepEqual(states(frames.next),{pi:'running',dsh:'running'});
    assert.deepEqual(states(frames.late),{pi:'running',dsh:'running'});
    assert.deepEqual(states(frames.terminal),{pi:'stopped',dsh:'failed'});
    assert.deepEqual(states(frames.unloaded),{pi:'unknown',dsh:'unknown'});
    assert.equal(listeners,0);
    assert.doesNotMatch(JSON.stringify(frames),/FAKE_PRIVATE|private-parent/);
    assert.equal(frames.start.find(r=>r.app==='dsh').title,'测试报告');
    if(detail) for(const step of ['green','next','terminal']) {
      assert.equal(frames[step].find(r=>r.app==='pi').title,'核对订单',step);
    }
    const socket=connect({port,host:'127.0.0.1'});
    const [error]=await once(socket,'error');
    assert.equal(error.code,'ECONNREFUSED');
  });
}
