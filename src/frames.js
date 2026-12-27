// What the physics worker sends the page: sixty frames for every simulated second.
// A frame is HEAD numbers about the machine, then seven for each part that has moved
// since the frame before, preceded by its number.
export const PHASES = ['ready', 'dosing', 'shaking', 'picking', 'carrying', 'waiting', 'placing', 'finished'];
export const F = { time: 0, door: 1, pan: 2, turn: 7, tip: 8, pose: 9, active: 15, ramp: 16, phase: 17, moved: 18 };
export const HEAD = 19, PART = 8;
export const POSE = ['pan', 't1', 't2', 'phi', 'roll', 'open'];
