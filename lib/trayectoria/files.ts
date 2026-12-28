/** What the road takes from the network. The build writes in each name what is inside, so browsers keep them for good. */
export const FILES = {
  ground: new URL("./files/suelo.avif", import.meta.url).href,
  town: new URL("./files/ciudad.bin", import.meta.url).href,
  mountains: new URL("./files/montanas.avif", import.meta.url).href,
  clouds: new URL("./files/nubes.avif", import.meta.url).href,
  plants: new URL("./files/plantas.avif", import.meta.url).href,
  car: new URL("./files/renault.bin", import.meta.url).href,
};
