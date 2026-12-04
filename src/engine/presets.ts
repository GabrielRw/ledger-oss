/** SPEC.md → Split engine → Presets. `label` is the English name for tests and docs; the drawer shows copy.presets[key]. */
export const PRESETS = [
  { key: "half", label: "50/50 of profit", formula: "distributable * 50%" },
  { key: "net30", label: "30% of net revenue", formula: "net * 30%" },
  { key: "recoup", label: "Owner recoups first 500", formula: "max(distributable - 500, 0) * 50%" },
  { key: "tiered", label: "Tiered", formula: "tier(distributable, 5000, 30%, 20%)" },
  { key: "retainer", label: "Retainer + bonus", formula: "200 + distributable * 10%" },
  { key: "capped", label: "Capped", formula: "min(distributable * 50%, 2000)" },
  { key: "yearOne", label: "Drops after year one", formula: "if(month <= 12, distributable * 50%, distributable * 30%)" },
] as const;

export type PresetKey = (typeof PRESETS)[number]["key"];
