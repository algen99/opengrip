// The generic food catalogue (kcal and grams per 100 g).
// Rounded generic reference estimates, not measurements of any product.
export type Food = [name: string, group: string, kcal: number, protein: number, carbs: number, fat: number, sugar: number, alcohol: number, aliases: string[]];

/** Generic categories read from reference screens: each anchor is (density position, kcal/100 g). One anchor spans a
 *  range of 16 % of its density through it; two set the slope by linear interpolation; cooking oil is constant. */
export const REFERENCE_DENSITIES: Record<string, [number, number][]> = {
  "Bread": [[0.5, 286.0]],
  "Cooking oil": [[0.0, 900.0], [1.0, 900.0]],
  "Fruit": [[1.0, 86.5]],
  "Grains & pasta (dry)": [[0.5, 365.3]],
  "Peanut butter": [[0.5, 593.7]],
  "Potato": [[0.13, 88.9], [0.48, 112.5]],
  "Protein powder": [[0.0, 352.0]],
  "Seeds": [[0.0, 498.0]],
  "Tofu": [[0.35, 121.5], [0.38, 127.0]],
  "Yogurt": [[0.11, 53.0], [0.20, 58.3]],
};

/** The linear kcal/100 g range through the available anchors, [at position 0, at position 1]. */
export function referenceRange(anchors: [number, number][]): [number, number] {
  const [position, density] = anchors[0];
  let slope: number;
  if (anchors.length === 1) slope = 0.16 * density;
  else {
    const [lastPosition, lastDensity] = anchors[anchors.length - 1];
    slope = (lastDensity - density) / (lastPosition - position);
  }
  const lower = density - position * slope;
  return [lower, lower + slope];
}

export const FOODS: Food[] = [
  ["Leafy greens", "vegetables", 22, 2, 4, 1, 0, 0, ["spinach", "lettuce", "kale"]],
  ["Broccoli", "vegetables", 34, 3, 7, 0, 0, 0, ["broccoli"]],
  ["Cauliflower", "vegetables", 25, 2, 5, 0, 0, 0, ["cauliflower"]],
  ["Carrots", "vegetables", 41, 1, 10, 0, 5, 0, ["carrot"]],
  ["Peppers", "vegetables", 31, 1, 6, 0, 4, 0, ["pepper", "bell pepper"]],
  ["Tomatoes", "vegetables", 18, 1, 4, 0, 3, 0, ["tomato"]],
  ["Potatoes", "starches", 77, 2, 17, 0, 1, 0, ["potato"]],
  ["Sweet potato", "starches", 86, 2, 20, 0, 4, 0, ["sweet potato", "yam"]],
  ["White rice, cooked", "grains", 130, 3, 28, 0, 0, 0, ["rice", "white rice"]],
  ["Brown rice, cooked", "grains", 123, 3, 26, 1, 0, 0, ["brown rice"]],
  ["Oats, dry", "grains", 389, 17, 66, 7, 1, 0, ["oat", "oatmeal"]],
  ["Pasta, cooked", "grains", 158, 6, 31, 1, 1, 0, ["pasta", "spaghetti"]],
  ["Bread, whole wheat", "grains", 247, 13, 41, 4, 6, 0, ["bread", "toast"]],
  ["Quinoa, cooked", "grains", 120, 4, 21, 2, 0, 0, ["quinoa"]],
  ["Beans, cooked", "legumes", 127, 9, 23, 1, 1, 0, ["beans", "kidney beans", "black beans"]],
  ["Lentils, cooked", "legumes", 116, 9, 20, 1, 2, 0, ["lentil"]],
  ["Chickpeas, cooked", "legumes", 164, 9, 27, 3, 5, 0, ["chickpea", "garbanzo"]],
  ["Tofu, firm", "plant proteins", 144, 17, 3, 9, 0, 0, ["tofu"]],
  ["Tempeh", "plant proteins", 195, 20, 8, 11, 0, 0, ["tempeh"]],
  ["Chicken breast, cooked", "meat", 165, 31, 0, 4, 0, 0, ["chicken", "chicken breast"]],
  ["Turkey breast, cooked", "meat", 135, 30, 0, 1, 0, 0, ["turkey"]],
  ["Beef, lean cooked", "meat", 217, 26, 0, 12, 0, 0, ["beef", "steak"]],
  ["Pork loin, cooked", "meat", 195, 27, 0, 9, 0, 0, ["pork"]],
  ["Eggs", "animal proteins", 143, 13, 1, 10, 0, 0, ["egg"]],
  ["Salmon", "fish", 208, 20, 0, 13, 0, 0, ["salmon"]],
  ["Tuna, canned", "fish", 116, 26, 0, 1, 0, 0, ["tuna"]],
  ["White fish", "fish", 105, 23, 0, 1, 0, 0, ["cod", "fish"]],
  ["Milk, 2%", "dairy", 50, 3, 5, 2, 5, 0, ["milk"]],
  ["Greek yogurt, plain", "dairy", 73, 10, 4, 2, 3, 0, ["yogurt", "greek yogurt"]],
  ["Cottage cheese", "dairy", 98, 11, 3, 4, 0, 0, ["cottage cheese"]],
  ["Cheddar cheese", "dairy", 403, 25, 1, 33, 0, 0, ["cheese", "cheddar"]],
  ["Apple", "fruit", 52, 0, 14, 0, 10, 0, ["apple"]],
  ["Banana", "fruit", 89, 1, 23, 0, 12, 0, ["banana"]],
  ["Orange", "fruit", 47, 1, 12, 0, 9, 0, ["orange"]],
  ["Berries", "fruit", 50, 1, 12, 0, 7, 0, ["berry", "berries", "blueberry", "strawberry"]],
  ["Avocado", "fruit", 160, 2, 9, 15, 1, 0, ["avocado"]],
  ["Almonds", "nuts and seeds", 579, 21, 22, 50, 4, 0, ["almond"]],
  ["Peanut butter", "nuts and seeds", 588, 25, 20, 50, 9, 0, ["peanut butter"]],
  ["Chia seeds", "nuts and seeds", 486, 17, 42, 31, 0, 0, ["chia"]],
  ["Olive oil", "fats", 884, 0, 0, 100, 0, 0, ["oil", "olive oil"]],
  ["Butter", "fats", 717, 1, 0, 81, 0, 0, ["butter"]],
  ["Mayonnaise", "fats", 680, 1, 1, 75, 0, 0, ["mayo", "mayonnaise"]],
  ["Dark chocolate", "sweets", 598, 8, 46, 43, 24, 0, ["chocolate"]],
  ["Granola", "sweets", 471, 10, 64, 20, 25, 0, ["granola"]],
  ["Ice cream", "sweets", 207, 4, 24, 11, 21, 0, ["ice cream"]],
  ["Honey", "sweets", 304, 0, 82, 0, 82, 0, ["honey"]],
  ["Beer", "drinks", 43, 0, 4, 0, 0, 3, ["beer"]],
  ["Wine", "drinks", 83, 0, 3, 0, 1, 7, ["wine"]],
  ["Fruit juice", "drinks", 45, 0, 11, 0, 10, 0, ["juice"]],
  ["Soft drink", "drinks", 41, 0, 10, 0, 10, 0, ["soda", "pop"]],
];
