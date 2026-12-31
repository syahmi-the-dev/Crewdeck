// Where the Office view's desks stand (app/lib/office.ts draws them). Apart from the room so the page can place the
// characters without loading three.js before the room is shown.

/** Desk centres on the floor, [x, z]: three at the back, two in front, the lounge on the right. */
export const DESKS: [number, number][] = [[-4.35, -1.67], [0, -1.67], [4.35, -1.67], [-3.52, 2.54], [1.27, 2.54]]
export const PER_FLOOR = DESKS.length
