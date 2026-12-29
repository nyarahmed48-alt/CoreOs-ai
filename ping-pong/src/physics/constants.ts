/** Real-world units throughout: metres, seconds, kilograms, radians. */
export const G = 9.81;
export const AIR_DENSITY = 1.2;

export const BALL_R = 0.02;
export const BALL_M = 0.0027;
export const BALL_AREA = Math.PI * BALL_R * BALL_R;
/** Drag coefficient of a smooth ball at table-tennis Reynolds numbers. */
export const CD = 0.45;
/** a = -DRAG_K * |v| * v */
export const DRAG_K = (0.5 * AIR_DENSITY * CD * BALL_AREA) / BALL_M;
/** a = LIFT_K * Cl * |v|^2, with Cl given by the spin ratio. */
export const LIFT_K = (0.5 * AIR_DENSITY * BALL_AREA) / BALL_M;
/** Spin loses about 1/e of itself every SPIN_TAU seconds in air. */
export const SPIN_TAU = 9;

export const TABLE_L = 2.74;
export const TABLE_W = 1.525;
export const TABLE_H = 0.76;
export const TABLE_THICK = 0.025;
export const HALF_L = TABLE_L / 2;
export const HALF_W = TABLE_W / 2;
export const NET_H = 0.1525;
/** The net overhangs each sideline by 15.25 cm. */
export const NET_HALF_W = HALF_W + 0.1525;
export const NET_TOP = TABLE_H + NET_H;

export const PADDLE_R = 0.088;
export const PADDLE_HALF_T = 0.0075;

/** Playing-area surrounds. */
export const COURT_HALF_W = 3.5;
export const COURT_HALF_L = 6;
export const BARRIER_H = 0.7;

export const DT = 1 / 480;

/** Side of the table: +1 is the player's end (+z), -1 the opponent's end. */
export type Side = 1 | -1;
export const other = (s: Side): Side => (s === 1 ? -1 : 1);

/** Height of the ball's centre when it touches the table. */
export const LAND_Y = TABLE_H + BALL_R;
