#!/usr/bin/env python3
"""
Check that new migrations only reference columns that actually exist.

Three migrations in a row failed on this: a column assumed rather than
read (`trades.created_at`, which is really `traded_at`), and function
signatures guessed rather than looked up. The migrations are applied by
hand in the Supabase SQL editor, so there is no migration runner to
catch it — the first feedback is an error partway through a script.

This builds a column inventory by parsing every migration up to 070,
then checks CREATE INDEX / COMMENT ON COLUMN / INSERT INTO in the newer
ones (071 and up) against it.

Run:  python3 scripts/verify-migration-columns.py

Deliberately naive: regex over SQL text, not a parser. It catches the
class of mistake that has actually bitten (a column that does not
exist) and will miss cleverer ones. Silence is not proof the migration
is correct, only that its column names resolve.
"""
# Build a column inventory from migrations 001..070, then check every
# table.column the newer migrations (071 and up) reference against it.
import re, glob, os

MIG = "supabase/migrations"
old = sorted(f for f in glob.glob(f"{MIG}/*.sql")
             if re.match(r"0(0\d|[1-6]\d|70)_", os.path.basename(f)))
new = sorted(f for f in glob.glob(f"{MIG}/*.sql")
             if re.match(r"07[1-9]_|08\d_", os.path.basename(f)))

cols = {}   # table -> set(columns)

def add(t, c):
    cols.setdefault(t.lower(), set()).add(c.lower())

for f in old:
    s = open(f).read()
    # CREATE TABLE [IF NOT EXISTS] name ( ... );
    for m in re.finditer(r"CREATE TABLE(?:\s+IF NOT EXISTS)?\s+(\w+)\s*\((.*?)\n\)\s*;", s, re.S | re.I):
        t, body = m.group(1), m.group(2)
        for line in body.split("\n"):
            line = line.strip()
            if not line or line.startswith("--"): continue
            cm = re.match(r"(\w+)\s+[A-Za-z]", line)
            if cm and cm.group(1).upper() not in ("PRIMARY","UNIQUE","CHECK","CONSTRAINT","FOREIGN","EXCLUDE"):
                add(t, cm.group(1))
    for m in re.finditer(r"ALTER TABLE\s+(\w+)\s+ADD COLUMN(?:\s+IF NOT EXISTS)?\s+(\w+)", s, re.I):
        add(m.group(1), m.group(2))
    for m in re.finditer(r"ALTER TABLE\s+(\w+)\s+RENAME COLUMN\s+(\w+)\s+TO\s+(\w+)", s, re.I):
        add(m.group(1), m.group(3))
    for m in re.finditer(r"ALTER TABLE\s+(\w+)\s+RENAME TO\s+(\w+)", s, re.I):
        if m.group(1).lower() in cols:
            cols[m.group(2).lower()] = set(cols[m.group(1).lower()])

# Tables my migrations create themselves — self-consistent, skip.
for f in new:
    s = open(f).read()
    for m in re.finditer(r"CREATE TABLE(?:\s+IF NOT EXISTS)?\s+(\w+)\s*\((.*?)\n\)\s*;", s, re.S | re.I):
        t, body = m.group(1), m.group(2)
        for line in body.split("\n"):
            line = line.strip()
            cm = re.match(r"(\w+)\s+[A-Za-z]", line)
            if cm and cm.group(1).upper() not in ("PRIMARY","UNIQUE","CHECK","CONSTRAINT","FOREIGN"):
                add(t, cm.group(1))
    for m in re.finditer(r"ALTER TABLE\s+(\w+)\s+RENAME COLUMN\s+(\w+)\s+TO\s+(\w+)", s, re.I):
        add(m.group(1), m.group(3))
    for m in re.finditer(r"ALTER TABLE\s+(\w+)\s+ADD COLUMN(?:\s+IF NOT EXISTS)?\s+(\w+)", s, re.I):
        add(m.group(1), m.group(2))
    for m in re.finditer(r"ALTER TABLE\s+(\w+)\s+RENAME TO\s+(\w+)", s, re.I):
        if m.group(1).lower() in cols:
            cols[m.group(2).lower()] = set(cols[m.group(1).lower()])

problems = []
for f in new:
    s = open(f).read()
    # CREATE INDEX ... ON table (cols)
    for m in re.finditer(r"CREATE\s+(?:UNIQUE\s+)?INDEX(?:\s+IF NOT EXISTS)?\s+\w+\s+ON\s+(\w+)\s*\(([^)]*)\)", s, re.I):
        t = m.group(1).lower()
        for c in m.group(2).split(","):
            c = c.strip().split()[0].strip().lower()
            if not c or "(" in c: continue
            if t in cols and c not in cols[t]:
                problems.append((os.path.basename(f), f"INDEX ON {t}({c})"))
    # COMMENT ON COLUMN table.col
    for m in re.finditer(r"COMMENT ON COLUMN\s+(\w+)\.(\w+)", s, re.I):
        t, c = m.group(1).lower(), m.group(2).lower()
        if t in cols and c not in cols[t]:
            problems.append((os.path.basename(f), f"COMMENT ON {t}.{c}"))
    # UPDATE table SET col = ..., col = ...
    #
    # Added after 077, which does most of its work inside plpgsql UPDATE
    # statements — exactly where a guessed column name hides. The body
    # runs to the first WHERE / RETURNING / semicolon.
    for m in re.finditer(r"UPDATE\s+(\w+)\s+SET\s+(.*?)(?:\bWHERE\b|\bRETURNING\b|;)", s, re.I | re.S):
        t = m.group(1).lower()
        if t not in cols: continue
        for assign in m.group(2).split(","):
            cm = re.match(r"\s*(\w+)\s*=", assign)
            if not cm: continue
            c = cm.group(1).lower()
            if c not in cols[t]:
                problems.append((os.path.basename(f), f"UPDATE {t} SET {c}"))

    # INSERT INTO table (cols)
    for m in re.finditer(r"INSERT INTO\s+(\w+)\s*\(([^)]*)\)", s, re.I):
        t = m.group(1).lower()
        for c in m.group(2).split(","):
            c = c.strip().lower()
            if t in cols and c and c not in cols[t]:
                problems.append((os.path.basename(f), f"INSERT INTO {t}({c})"))

print(f"inventory: {len(cols)} tables\n")
if problems:
    print("PROBLEMS:")
    for f, p in problems: print(f"  {f}: {p}")
else:
    print("No unknown column references in 071+.")
