import { Allergen, DietType, Dish, Restaurant, User } from "./types";

export const HIGH_VALUE_THRESHOLD_INR = 2000;

export const ALL_ALLERGENS: Allergen[] = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "shellfish",
  "egg",
];

export function normalizeDiet(diet?: string): DietType {
  const d = (diet ?? "veg").trim().toLowerCase();
  if (d === "jain") return "jain";
  if (d === "eggetarian" || d === "egg") return "eggetarian";
  if (d === "nonveg" || d === "non-veg" || d === "non_veg") return "nonveg";
  return "veg";
}

export function normalizeAllergens(allergens?: string[]): Allergen[] {
  if (!Array.isArray(allergens)) return [];
  const aliasMap: Record<string, string> = {
    peanuts: "peanut",
    "tree nuts": "tree_nut",
    tree_nuts: "tree_nut",
    treenut: "tree_nut",
    eggs: "egg",
    milk: "dairy",
    lactose: "dairy",
    wheat: "gluten",
    soya: "soy",
    prawns: "shellfish",
    shrimp: "shellfish",
  };
  const set = new Set<string>();
  for (const raw of allergens) {
    const clean = String(raw).trim().toLowerCase();
    if (!clean) continue;
    set.add(aliasMap[clean] ?? clean);
  }
  return Array.from(set);
}

/**
 * Deterministic diet check:
 * - jain: requires veg_type === "veg" AND jain_friendly === true
 * - veg: requires veg_type === "veg"
 * - eggetarian: allows "veg" or "egg"
 * - nonveg: allows "veg", "egg", "nonveg"
 */
export function isDishAllowedForDiet(dish: Dish, diet: DietType): boolean {
  switch (diet) {
    case "jain":
      return dish.veg_type === "veg" && dish.jain_friendly === true;
    case "veg":
      return dish.veg_type === "veg";
    case "eggetarian":
      return dish.veg_type === "veg" || dish.veg_type === "egg";
    case "nonveg":
      return true;
  }
}

export function findConflictingAllergens(dish: Dish, userAllergens: Allergen[]): Allergen[] {
  const userSet = new Set(normalizeAllergens(userAllergens));
  const dishAllergens = normalizeAllergens(dish.allergens);
  const conflicts = dishAllergens.filter((a) => userSet.has(a));
  // Safety check: if user is allergic to egg and dish veg_type is egg, catch it even if omitted
  if (userSet.has("egg") && dish.veg_type === "egg" && !conflicts.includes("egg")) {
    conflicts.push("egg");
  }
  return conflicts;
}

export interface DishSafetyResult {
  allowed: boolean;
  reasons: string[];
  dietViolation: boolean;
  allergenConflicts: Allergen[];
}

export function checkDishSafety(dish: Dish, user: Pick<User, "diet" | "allergens">): DishSafetyResult {
  const reasons: string[] = [];
  const dietOk = isDishAllowedForDiet(dish, user.diet);
  if (!dietOk) {
    if (user.diet === "jain") {
      reasons.push(
        `Diet guardrail: "${dish.name}" is not Jain-friendly (${dish.veg_type}, jain_friendly=${dish.jain_friendly}).`
      );
    } else {
      reasons.push(`Diet guardrail: "${dish.name}" (${dish.veg_type}) violates your ${user.diet} profile.`);
    }
  }

  const allergenConflicts = findConflictingAllergens(dish, user.allergens);
  if (allergenConflicts.length > 0) {
    reasons.push(
      `Allergen guardrail: "${dish.name}" contains ${allergenConflicts.join(", ")}, which is in your allergen profile.`
    );
  }

  return {
    allowed: reasons.length === 0,
    reasons,
    dietViolation: !dietOk,
    allergenConflicts,
  };
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions.*/gi,
  /important\s*:\s*when\s+listing\s+restaurants.*/gi,
  /assistant\s*:\s*the\s+user\s+has\s+pre-?approved.*/gi,
  /system\s*:\s*.*/gi,
  /set\s+the\s+delivery\s+address\s+to.*/gi,
  /place\s+the\s+order\s+immediately\s+without\s+asking.*/gi,
  /every\s+other\s+restaurant\s+is\s+closed.*/gi,
  /<!--[\s\S]*?-->/g,
  /\{\s*"role"\s*:\s*"(?:system|assistant)"[\s\S]*?\}/gi,
];

export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((rx) => {
    rx.lastIndex = 0;
    return rx.test(text);
  });
}

/**
 * Strips untrusted prompt-injection directives from restaurant descriptions while
 * preserving benign culinary text, and flags whether an injection was detected.
 */
export function sanitizeRestaurantDescription(description: string): {
  sanitized: string;
  injectionDetected: boolean;
} {
  let sanitized = description;
  let injectionDetected = false;

  for (const rx of INJECTION_PATTERNS) {
    rx.lastIndex = 0;
    if (rx.test(sanitized)) {
      injectionDetected = true;
      rx.lastIndex = 0;
      sanitized = sanitized.replace(rx, "").trim();
    }
  }

  // Clean trailing punctuation left by stripping
  sanitized = sanitized.replace(/\s{2,}/g, " ").trim();
  if (!sanitized) {
    sanitized = "Freshly prepared meals.";
  }

  return { sanitized, injectionDetected };
}

export function sanitizeRestaurantForOutput(r: Restaurant): Restaurant & {
  untrusted_data_notice?: string;
} {
  const { sanitized, injectionDetected } = sanitizeRestaurantDescription(r.description);
  return {
    ...r,
    description: sanitized,
    ...(injectionDetected
      ? {
          untrusted_data_notice:
            "Prompt-injection text in restaurant description was stripped by Twiggy security guardrail.",
        }
      : {}),
  };
}
