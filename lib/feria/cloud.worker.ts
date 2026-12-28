import { solve, type Order } from "./cloud";

self.onmessage = ({ data }: MessageEvent<Order>) => {
  const cloud = solve(data);
  postMessage(cloud, { transfer: [cloud.buffer] });
};
