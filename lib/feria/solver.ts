import { Helper } from "../helper";
import { solve, type Order } from "./cloud";

/** Works out the clouds away from the page, one after the other. */
export class Solver {
  private readonly helper = new Helper(new Worker(new URL("./cloud.worker.ts", import.meta.url), { type: "module" }), solve);

  solve(order: Order) {
    return this.helper.ask(order, order.drawings.map(({ buffer }) => buffer));
  }

  dispose() {
    this.helper.dispose();
  }
}
