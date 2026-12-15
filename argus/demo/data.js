/*
  Argus AIV — digital twin data. Everything the simulator and the 3D scene use starts here.
  Units: metres and seconds. x points east (right), z points south (towards the viewer).
  FICTIONAL: Argus is a concept product made for learning. No real site, company or vehicle.
*/
(function (root) {
  const D = {
    meta: { product: "Argus AIV", series: "Glass Cockpit", day: 2, note: "Concept product, fictional warehouse and data." },

    floor: { x0: -33, x1: 33, z0: -18, z1: 16 },

    // Rack rows (blocks that occlude cameras and lasers). x0..x1, z0..z1
    racks: [
      { x0: -27, x1: 3, z0: -10.7, z1: -9.3 },
      { x0: -27, x1: 3, z0: -4.7, z1: -3.3 },
      { x0: -27, x1: 3, z0: 1.3, z1: 2.7 },
      { x0: -27, x1: 3, z0: 7.3, z1: 8.7 }
    ],

    // Barriers: they block people and vehicles, not cameras (mesh fences, glass)
    fences: [
      { x0: 13.2, z0: -17, x1: 13.2, z1: -5 },
      { x0: 13.2, z0: -5, x1: 29, z1: -5 }
    ],

    // Painted pedestrian crossings (zebra) across the main lanes
    crossings: [{ x0: 9.2, x1: 12.4, z0: 0.2, z1: 1.8 }],

    // Areas, for drawing and labels
    zones: [
      { id: "pack", name: "Pick & pack", x0: 13.6, x1: 29, z0: -17, z1: -5.4 },
      { id: "dock", name: "Docks", x0: 16, x1: 30, z0: 9, z1: 15.6 },
      { id: "store", name: "Pallet storage", x0: -27, x1: 3, z0: -11, z1: 9 }
    ],

    // The vehicle we follow. A closed loop with tasks.
    ego: {
      id: "AIV-01",
      vmax: 2.2, accel: 0.9, decel: 1.8, emergency: 2.6,   // m/s, m/s²
      length: 2.6, width: 1.2,
      route: [
        { x: 24, z: 12, task: "drop", label: "Dock 2" },
        { x: 10.4, z: 12 },
        { x: 10.4, z: -1 },
        { x: -9, z: -1, task: "pick", label: "Rack B-14" },
        { x: -29, z: -1 },
        { x: -29, z: -13 },
        { x: 11.6, z: -13 },
        { x: 11.6, z: 6.4 },
        { x: 24, z: 6.4 }
      ],
      dwell: 4.5
    },

    // A second Argus vehicle working the next aisle. It shares what it sees with AIV-01.
    buddy: {
      id: "AIV-02",
      vmax: 1.6,
      route: [{ x: 6.2, z: 6.6 }, { x: -21, z: 6.6 }],
      pingpong: true, dwell: 3.5
    },

    // Manual forklift driven by a person (does not react to anything)
    forklift: {
      id: "Forklift F-3",
      speed: 2.0,
      route: [{ x: -25, z: 12.4 }, { x: 8.8, z: 12.4 }],
      pingpong: true, dwell: 2.5
    },

    // People on the floor. pingpong = walk back and forth; pause = seconds at each end
    people: [
      { id: "P1", role: "Picker",        speed: 1.0, route: [{ x: -22, z: -7 }, { x: 1, z: -7 }], pingpong: true, pause: 2 },
      { id: "P2", role: "Picker",        speed: 0.8, route: [{ x: -17, z: 0.8 }, { x: 1.5, z: 0.8 }], pingpong: true, pause: 3 },
      { id: "P3", role: "Packer",        speed: 1.25, route: [{ x: 19, z: 1.0 }, { x: 5, z: 1.0 }, { x: 5, z: 3.6 }, { x: -5, z: 3.6 }, { x: 5, z: 3.6 }, { x: 5, z: 1.0 }], pause: 1.5 },
      { id: "P4", role: "Supervisor",    speed: 1.15, route: [{ x: -12, z: 5.0 }, { x: 15, z: 5.0 }], pingpong: true, pause: 5 },
      { id: "P5", role: "Packer",        speed: 0.9, route: [{ x: 13.8, z: -16 }, { x: 13.8, z: -7 }], pingpong: true, pause: 2.5 },
      { id: "P6", role: "Packer",        speed: 0.85, route: [{ x: 16, z: -15 }, { x: 22, z: -15 }, { x: 22, z: -8 }, { x: 16, z: -8 }], pause: 1 },
      { id: "P8", role: "Packer",        speed: 0.45, route: [{ x: 14.1, z: -14.2 }, { x: 14.1, z: -11.8 }], pingpong: true, pause: 3 },
      { id: "P7", role: "Dock lead",     speed: 1.0, route: [{ x: 18, z: 14.2 }, { x: 28, z: 14.2 }], pingpong: true, pause: 4 }
    ],

    perception: {
      range: 16,               // m, dome cameras
      predictHorizon: 3.0,     // s, intent prediction
      conflictGap: 0.6,        // m, predicted clearance (beyond bodies) that counts as a conflict
      passCap: 1.3,            // m/s, gentle speed when passing close to a person
      protective: 1.1          // m, minimum clearance kept from a person
    },

    // Classic AGV with laser safety fields (rectangles ahead of the vehicle)
    agv: {
      width: 1.5, warnWidth: 2.4, base: 1.5, perMs: 1.4, warnFactor: 2.0, slow: 0.4,
      // Fixed slow zones, set up by hand where people may be (the AGV cannot tell when it is safe)
      slowZones: [
        { name: "Storage aisles", x0: -33, x1: 4, z0: -12, z1: 10, vmax: 1.2 },
        { name: "Crossing", x0: 8.5, x1: 13, z0: -1.5, z1: 3.5, vmax: 1.0 },
        { name: "Docks", x0: 16, x1: 30, z0: 9, z1: 16, vmax: 1.2 }
      ]
    },

    shiftSeconds: 600          // length of the comparison shift on the website
  };
  if (typeof module !== "undefined" && module.exports) module.exports = D;
  else root.ARGUS_DATA = D;
})(typeof window !== "undefined" ? window : this);
