-- WeighIn's tables (prefixed weighin_): created where missing at every start. Names
-- unique per kind (custom foods, meals) and the removal of a parent's rows are kept by the app (src/weighin/data.ts).
CREATE TABLE IF NOT EXISTS weighin_profile (id INTEGER PRIMARY KEY CHECK (id = 1), settings TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS weighin_days (day TEXT PRIMARY KEY, weight REAL, weight_recorded TEXT, estimate REAL,
    fasted INTEGER NOT NULL DEFAULT 0, steps INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS weighin_food (id INTEGER PRIMARY KEY, day TEXT NOT NULL, time TEXT NOT NULL, name TEXT NOT NULL,
    grams REAL, density_position REAL, kcal REAL NOT NULL, protein REAL, carbs REAL, fat REAL, sugar REAL, alcohol REAL);
CREATE TABLE IF NOT EXISTS weighin_activity (id INTEGER PRIMARY KEY, day TEXT NOT NULL, time TEXT NOT NULL, kind TEXT NOT NULL,
    kcal REAL NOT NULL, duration_minutes REAL);
CREATE TABLE IF NOT EXISTS weighin_custom_food (id INTEGER PRIMARY KEY, name TEXT NOT NULL, density INTEGER NOT NULL,
    kcal REAL NOT NULL, protein REAL, carbs REAL, fat REAL, sugar REAL, alcohol REAL);
CREATE TABLE IF NOT EXISTS weighin_density_samples (id INTEGER PRIMARY KEY, density INTEGER NOT NULL, grams REAL NOT NULL,
    kcal REAL NOT NULL);
CREATE TABLE IF NOT EXISTS weighin_meals (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS weighin_meal_items (id INTEGER PRIMARY KEY, meal INTEGER NOT NULL, name TEXT NOT NULL, grams REAL,
    density_position REAL, kcal REAL NOT NULL, protein REAL, carbs REAL, fat REAL, sugar REAL, alcohol REAL);
