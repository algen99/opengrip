-- OpenGrip's tables (WeighIn's are in weighin.sql).

CREATE TABLE sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_number INTEGER NOT NULL, date_time TEXT NOT NULL,
                    side TEXT NOT NULL, gripper TEXT NOT NULL, reps INTEGER NOT NULL,
                    rest INTEGER NOT NULL, weight REAL NOT NULL, max_hold REAL NOT NULL,
                    rep1 REAL, mode TEXT NOT NULL, rep_times TEXT NOT NULL, run_id TEXT NOT NULL DEFAULT ''
                );
CREATE TABLE imports (source TEXT PRIMARY KEY);
CREATE TABLE devices (name TEXT PRIMARY KEY, added INTEGER NOT NULL, bilateral INTEGER NOT NULL DEFAULT 0, muscle TEXT NOT NULL DEFAULT '');
CREATE TABLE onboarding_attempts (gripper TEXT NOT NULL, side TEXT NOT NULL,
                               at REAL NOT NULL, weight REAL NOT NULL, hold REAL NOT NULL);
CREATE TABLE climbs (
                day TEXT NOT NULL, location TEXT NOT NULL, minutes INTEGER NOT NULL, rpe INTEGER NOT NULL
            , logged TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '');
CREATE TABLE preferences (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE sick_day_starts (session_id INTEGER PRIMARY KEY, day TEXT NOT NULL);
CREATE TABLE session_edits (
                week TEXT PRIMARY KEY, session_id INTEGER NOT NULL, original_date_time TEXT NOT NULL
            );
CREATE TABLE physical_plans (
                id INTEGER PRIMARY KEY, method TEXT, movement_group TEXT, exercise TEXT, start TEXT,
                weeks INTEGER, weekdays TEXT, setup TEXT, enabled INTEGER DEFAULT 1);
CREATE TABLE physical_records (
                plan INTEGER, day TEXT, work TEXT, actual TEXT, note TEXT, PRIMARY KEY(plan,day));
CREATE TABLE physical_taps (plan INTEGER, day TEXT, label TEXT, at TEXT, reps INTEGER);
CREATE TABLE physical_tap_size (label TEXT PRIMARY KEY, reps INTEGER);
CREATE TABLE habits (id INTEGER PRIMARY KEY, name TEXT NOT NULL,
                          slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 9), active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE habit_days (habit INTEGER NOT NULL, day TEXT NOT NULL,
                          PRIMARY KEY(habit, day));
CREATE TABLE supplements (day TEXT NOT NULL, activity TEXT NOT NULL,
                          minutes INTEGER NOT NULL, rpe INTEGER NOT NULL, notes TEXT NOT NULL DEFAULT '');
CREATE TABLE curve_settings (
                id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL,
                equipment TEXT NOT NULL, plate_rest INTEGER NOT NULL);
CREATE TABLE curve_timer (
                id INTEGER PRIMARY KEY CHECK(id=1), version TEXT NOT NULL, run TEXT);
CREATE UNIQUE INDEX active_habit_slot ON habits(slot) WHERE active=1;
