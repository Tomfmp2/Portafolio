/** Milliseconds that a worker has to come. */
const PATIENCE = 4000;

interface Errand<Order, Answer> {
  order: Order;
  transfer: Transferable[];
  done: (answer: Answer) => void;
}

/**
 * Somebody who works away from the page. The code of a worker is one more download, and a connection can get
 * stuck: if it does not come in time, the page does its work with the same function. It is slower, but nobody
 * is left waiting.
 */
export class Helper<Order, Answer> {
  /** What nobody has begun yet, and those who wait for the worker, that answers in the order in which it is asked. */
  private readonly errands: Errand<Order, Answer>[] = [];
  private readonly waiting: ((answer: Answer) => void)[] = [];
  private state: "coming" | "late" | "here" = "coming";
  private page: Promise<unknown> = Promise.resolve();
  private readonly clock: number;

  constructor(private readonly worker: Worker, private readonly work: (order: Order) => Answer) {
    const late = () => {
      if (this.state === "coming") this.state = "late";
      this.attend();
    };
    this.clock = window.setTimeout(late, PATIENCE);
    worker.onerror = late;
    worker.onmessage = ({ data }: MessageEvent<Answer | null>) => {
      if (data !== null) return this.waiting.shift()?.(data);
      clearTimeout(this.clock);
      this.state = "here";
      this.attend();
    };
  }

  ask(order: Order, transfer: Transferable[] = []) {
    return new Promise<Answer>((done) => {
      this.errands.push({ order, transfer, done });
      this.attend();
    });
  }

  dispose() {
    clearTimeout(this.clock);
    this.errands.length = 0;
    this.worker.terminate();
  }

  private attend() {
    if (this.state === "coming") return;
    for (const { order, transfer, done } of this.errands.splice(0)) {
      if (this.state === "here") {
        this.waiting.push(done);
        this.worker.postMessage(order, transfer);
      } else {
        // One in each frame, so that the page can still be moved.
        this.page = this.page.then(() => {
          done(this.work(order));
          return new Promise(requestAnimationFrame);
        });
      }
    }
  }
}

/** The side of the worker. The first thing that it says, before any answer, is that it is here. */
export function serve<Order, Answer>(work: (order: Order) => Answer, buffersOf: (answer: Answer) => Transferable[]) {
  self.onmessage = ({ data }: MessageEvent<Order>) => {
    const answer = work(data);
    postMessage(answer, { transfer: buffersOf(answer) });
  };
  postMessage(null);
}
