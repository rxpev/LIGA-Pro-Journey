import assert from 'node:assert/strict';
import { LoopStatus, MiddlewareType, Runtime } from './engine';

async function main() {
  for (const phase of ['event', 'tick', 'end'] as const) {
    const runtime = new Runtime();
    runtime.log = { info() {}, warn() {} } as unknown as Runtime['log'];
    let days = 0;
    let finished = 0;
    runtime.register(MiddlewareType.TICK_START, async () => {
      days += 1;
      runtime.input = [{ type: 'incoming-message' }];
    });
    runtime.register('incoming-message', async () => {
      if (phase === 'event') runtime.stop();
    });
    runtime.register(MiddlewareType.TICK, async () => {
      if (phase === 'tick') runtime.stop();
    });
    runtime.register(MiddlewareType.TICK_END, async (_, status) => {
      if (phase === 'end') runtime.stop();
      else assert.equal(status, LoopStatus.TERMINATED);
      // End-of-day work can deliver messages after the status was computed.
      assert.equal(runtime.stopRequested, true);
    });
    runtime.register(MiddlewareType.LOOP_FINISH, async () => {
      finished += 1;
    });

    // Even initialization runs that ignore handler return values honor messages.
    await runtime.start(7, true);
    assert.equal(days, 1, `Message during ${phase} must stop the run`);
    assert.equal(finished, 1);
    assert.equal(runtime.running, false);
    assert.equal(runtime.stopRequested, false);
  }
  console.log('Calendar message stop regression checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
