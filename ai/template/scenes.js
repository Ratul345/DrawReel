// Empty project. `c`, W and H (the video size) are already defined. See AGENTS.md.
// Add one entry to S for every shot name used in project.json, e.g.  day(t, p) { ... }
const F = size => `700 ${size}px 'Nirmala UI'`;

function fillR(x, y, w, h, r, color) {
  c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = color; c.fill();
}

const S = {};
