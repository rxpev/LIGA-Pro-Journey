/**
 * The engine loop module runs middleware on a loop.
 *
 * The `onTickStart` middleware is required since it collects the
 * input data to pass on to other middleware during a tick.
 *
 * Unlike the `onTick` middleware, the `generic` middleware is only executed if
 * the current tick's input data contains its registered unique identifier.
 *
 * The `onLoopFinish` middleware is only executed once at the end of the final loop.
 *
 * # Usage
 *
 * ```js
 * # passes <some_data> to subsequent middleware
 * Runtime.Instance.register('onTickSTart', () => Runtime.Instance.setInput(<some_data>))
 *
 * # can use <some_data> in its callback
 * Runtime.Instance.register('<some_identifier>', <some_callback>);
 * Runtime.Instance.register('onTick', <some_callback>);
 * ```
 *
 * @module
 */
import log from 'electron-log';
import { flatten } from 'lodash';

/** @enum */
export enum LoopStatus {
  RUNNING = 0,
  TERMINATED = 1,
}

/** @enum */
export enum MiddlewareType {
  LOOP_FINISH = 'onLoopFinish',
  TICK = 'onTick',
  TICK_END = 'onTickEnd',
  TICK_START = 'onTickStart',
}

/** @interface */
export interface MiddlewareCallback {
  (data?: unknown, status?: LoopStatus): Promise<unknown>;
}

/** A handler for adjacent calendar entries of the same generic type. */
export interface MiddlewareBatchCallback {
  (items: Array<{ type: string } & unknown>): Promise<unknown>;
}

/** @interface */
export interface Middleware {
  type: MiddlewareType | string;
  callback: MiddlewareCallback;
}

/**
 * The runtime class supports only one instance at a time so middleware
 * can be registered from anywhere in the application.
 *
 * @class
 */
export class Runtime {
  /**
   * Holds the reference to the singleton instance.
   *
   * @constant
   */
  private static instance: Runtime;

  /**
   * Engine loop abort controller.
   *
   * @constant
   */
  private abortController: AbortController;

  /** Whether the engine is currently advancing the calendar. */
  public get running() {
    return Boolean(this.abortController);
  }

  /** Whether a stop was requested during the current calendar day. */
  public get stopRequested() {
    return Boolean(this.abortController?.signal.aborted);
  }

  /**
   * The main loop interval reference.
   *
   * @constant
   */
  private loop: NodeJS.Timer;

  /**
   * Contains the registered middleware.
   *
   * @constant
   */
  private middleware = {
    [MiddlewareType.LOOP_FINISH]: [] as Middleware[],
    [MiddlewareType.TICK]: [] as Middleware[],
    [MiddlewareType.TICK_END]: [] as Middleware[],
    [MiddlewareType.TICK_START]: [] as Middleware[],
    generic: [] as Middleware[],
  };

  // Adjacent-only batching keeps every different calendar event as a strict
  // chronological boundary.
  private batchMiddleware = new Map<string, MiddlewareBatchCallback>();

  /**
   * The input data for each tick.
   *
   * @constant
   */
  public input: Array<{ type: string } & unknown>;

  /**
   * Scoped electron-log instance.
   *
   * @constant
   */
  public log: log.LogFunctions;

  /**
   * Static getter method to instantiate
   * the singleton instance.
   *
   * @function
   */
  public static get Instance() {
    if (!Runtime.instance) {
      Runtime.instance = new this();
      Runtime.instance.log = log.scope('engine');
    }

    return Runtime.instance;
  }

  /**
   * Registers engine middleware.
   *
   * @param type The middleware type.
   * @param callback The middleware callback.
   * @function
   */
  public register(type: Middleware['type'], callback: MiddlewareCallback) {
    if (type in this.middleware) {
      this.middleware[type as MiddlewareType].push({ type, callback });
    } else {
      this.middleware.generic.push({ type, callback });
    }
  }

  /**
   * Executes generic middleware which is only executed
   * if the current tick's input data contains
   * its registered unique identifier.
   *
   * @param item The tick item.
   * @function
   */
  private async runGenericMiddleware(item: (typeof this.input)[number]) {
    const middleware = this.middleware.generic.filter((m) => m.type === item.type);
    return Promise.all(middleware.map((m) => m.callback(item)));
  }

  /**
   * Starts the engine loop.
   *
   * @param max               The maximum ticks to iterate through.
   * @param ignoreTermSignal  If set to true, will ignore any exit requests from middleware.
   * @function
   */
  public async start(max: number, ignoreTermSignal = false) {
    // bail if no init middleware was registered
    const [onTickStart] = this.middleware.onTickStart;
    const [onLoopFinish] = this.middleware.onLoopFinish;

    if (!onTickStart) {
      throw new Error(`'${MiddlewareType.TICK_START}' middleware has not been registered!`);
    }

    // bail if there is already a loop running
    if (this.abortController) {
      throw new Error('Engine loop is already in progress!');
    } else {
      this.abortController = new AbortController();
    }

    // clear previous performance marks and measures
    performance.clearMarks();
    performance.clearMeasures();

    try {
      // run the loop
      for (let tick = 0; tick < max; tick++) {
        // start benchmarking
        const perfMarkname = String(tick);
        performance.mark(perfMarkname);

        // the `onTickStart` middleware will refresh
        // the data object on every tick
        await onTickStart.callback();

        // run generic middleware sequentially to keep calendar side-effects deterministic
        // (multiple same-day competition starts can otherwise race each other).
        const genericResults = [] as unknown[];
        for (let index = 0; index < this.input.length; ) {
          const item = this.input[index];
          const batch = this.batchMiddleware.get(item.type);
          if (!batch) {
            genericResults.push(await this.runGenericMiddleware(item));
            index += 1;
            continue;
          }

          let end = index + 1;
          while (end < this.input.length && this.input[end].type === item.type) end += 1;
          genericResults.push(await batch(this.input.slice(index, end)));
          index = end;
        }

        // run tick middleware after generic handlers complete
        const tickResults = await Promise.all(
          this.middleware.onTick.map((m) => m.callback(this.input)),
        );
        const results = [...genericResults, ...tickResults];

        // check if any middleware returned falsy
        const terminate = !ignoreTermSignal && flatten(results).findIndex((r) => r === false) > -1;

        // run the end tick middleware and bump our tick count
        if (this.middleware.onTickEnd) {
          await Promise.all(
            this.middleware.onTickEnd.map((item) =>
              item.callback(
                this.input,
                terminate || this.stopRequested ? LoopStatus.TERMINATED : LoopStatus.RUNNING,
              ),
            ),
          );
        }

        // Include result recording, transfers, news and all end-of-day work.
        performance.measure(perfMarkname, perfMarkname);

        if (this.abortController.signal.aborted) {
          this.log.warn('Engine stop signal detected!');
        }

        // run end-loop middleware if we've reached our max iterations
        // or any middleware sent a termination signal
        if (tick >= max - 1 || terminate || this.abortController.signal.aborted) {
          // output benchmark timings
          const entries = performance.getEntriesByType('measure');
          const total = entries.map((entry) => entry.duration).reduce((a, b) => a + b);
          const avg = total / entries.length;
          this.log.info('Total Loops: %d', tick + 1);
          this.log.info('Total Loop Time: %dms', Math.floor(total));
          this.log.info('Average Loop Time: %dms', Math.floor(avg));

          // run end-loop middleware, if any, then bail
          await (onLoopFinish?.callback(this.input) || Promise.resolve());
          break;
        }
      }
    } finally {
      // clean up, even when a calendar callback throws
      this.abortController = null;
    }

    return Promise.resolve();
  }

  public registerBatch(type: string, callback: MiddlewareBatchCallback) {
    if (this.batchMiddleware.has(type)) {
      throw new Error(`Batch middleware already registered for '${type}'.`);
    }
    this.batchMiddleware.set(type, callback);
  }

  /**
   * Stops the engine loop.
   */
  public stop() {
    if (!this.abortController) {
      this.log.warn('Engine loop not running. Nothing to stop.');
      return;
    }

    if (this.abortController.signal.aborted) {
      this.log.warn('Engine stop signal already sent.');
      return;
    }

    this.abortController.abort();
  }
}
