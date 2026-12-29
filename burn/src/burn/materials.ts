/** Fire behaviour per material. Temperatures in kelvin, times in seconds at spread speed 1. */
export interface FuelSpec {
  name: string;
  /** starts to smoke / catches with a pilot flame */
  pyrolysis: number; ignite: number;
  /** flaming time and glowing-coal time of one cell */
  burn: number; coal: number;
  heatRate: number;   // how quickly it warms when a flame touches it (K/s)
  conduct: number;    // conduction to neighbours (1/s)
  flame: number;      // flame output 0..1
  smoke: number;      // smoke while flaming
  smoulder: number;   // smoke while heating or glowing
  dark: number;       // 0 white steam .. 1 black soot
  kind: number;       // 0 wood-like flame, 1 hydrocarbon flame
  embers: number;
  moisture: number;
  interior: boolean;  // inner cells wait for the surface to char
}

const f = (o: Partial<FuelSpec> & { name: string }): FuelSpec => ({
  pyrolysis: 470, ignite: 610, burn: 60, coal: 60, heatRate: 200, conduct: 0.03, flame: 1, smoke: 0.05, smoulder: 0.03,
  dark: 0.35, kind: 0, embers: 0.4, moisture: 0.1, interior: false, ...o,
});

export const FUELS: FuelSpec[] = [
  f({ name: 'none' }),
  f({ name: 'wood', burn: 95, coal: 130, heatRate: 150, conduct: 0.02, smoke: 0.012, smoulder: 0.03, dark: 0.22, embers: 0.45, moisture: 0.12, interior: true }),
  f({ name: 'oil', pyrolysis: 400, ignite: 460, burn: 260, coal: 1, heatRate: 420, conduct: 0.25, flame: 4.2, smoke: 0.35, smoulder: 0.02, dark: 1, kind: 1, embers: 0.06, moisture: 0 }),
  f({ name: 'leaf', pyrolysis: 420, ignite: 500, burn: 4.2, coal: 2.5, heatRate: 420, conduct: 0.05, flame: 1, smoke: 0.12, smoulder: 0.11, dark: 0.12, embers: 1, moisture: 0.3 }),
  f({ name: 'twig', burn: 16, coal: 26, heatRate: 200, conduct: 0.03, flame: 0.75, smoke: 0.03, smoulder: 0.02, embers: 0.7, moisture: 0.1 }),
  f({ name: 'metal', ignite: 1e9, pyrolysis: 1e9, heatRate: 34, conduct: 0.35, flame: 0, smoke: 0, smoulder: 0, embers: 0, moisture: 0 }),
  f({ name: 'kindling', burn: 34, coal: 60, heatRate: 330, conduct: 0.03, smoke: 0.008, dark: 0.2, embers: 0.8, moisture: 0.04, interior: true }),
  f({ name: 'needles', pyrolysis: 430, ignite: 520, burn: 7.5, coal: 4, heatRate: 170, conduct: 0.04, flame: 1, smoke: 0.045, smoulder: 0.04, dark: 0.1, embers: 0.5, moisture: 0.22 }),
  f({ name: 'bark', burn: 48, coal: 70, heatRate: 210, conduct: 0.03, flame: 0.8, smoke: 0.02, smoulder: 0.03, dark: 0.3, embers: 0.3, moisture: 0.08 }),
];
export const fuelId = (n: string) => FUELS.findIndex((x) => x.name === n);
export const WOOD = 1, OIL = 2, LEAF = 3, TWIG = 4, METAL = 5, KINDLING = 6, NEEDLES = 7, BARK = 8;
