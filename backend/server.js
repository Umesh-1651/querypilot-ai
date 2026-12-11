
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const multer = require("multer");
const crypto = require("crypto");
const XLSX = require("xlsx");
const initSqlJs = require("sql.js");
const { GoogleGenAI } = require("@google/genai");

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /\.(csv|xlsx|xls)$/i.test(file.originalname);
    if (allowed) return cb(null, true);
    cb(new Error("Only CSV and Excel files are supported."));
  },
});

let SQL;
const datasets = new Map();

function cleanColumnName(name, index) {
  let cleaned = String(name || `column_${index + 1}`)
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, "_");

  if (!cleaned || /^\d/.test(cleaned)) {
    cleaned = `column_${index + 1}_${cleaned}`;
  }

  return cleaned;
}

function quoteIdentifier(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function inferType(values) {
  const nonEmpty = values.filter(
    (value) => value !== null && value !== undefined && value !== ""
  );

  if (
    nonEmpty.length > 0 &&
    nonEmpty.every((value) => Number.isFinite(Number(value)))
  ) {
    return "REAL";
  }

  return "TEXT";
}

function friendlyError(error) {
  const message = String(error?.message || "").toLowerCase();

  if (
    message.includes("fetch failed") ||
    message.includes("timeout") ||
    message.includes("network")
  ) {
    return "Could not connect to Gemini. Please try again.";
  }

  if (message.includes("429") || message.includes("quota")) {
    return "Gemini API limit reached. Please try again later.";
  }

  return "Something went wrong. Please try again.";
}

app.get("/", (req, res) => {
  res.json({
    message: "QueryPilot AI backend is running!",
  });
});

// Upload CSV or Excel dataset
app.post("/api/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: "Please upload a CSV or Excel file.",
      });
    }

    const workbook = XLSX.read(req.file.buffer, {
      type: "buffer",
      cellDates: false,
    });

    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];

    const rawRows = XLSX.utils.sheet_to_json(sheet, {
      defval: "",
      raw: false,
    });

    if (!rawRows.length) {
      return res.status(422).json({
        error: "The uploaded file contains no data rows.",
      });
    }

    if (rawRows.length > 10000) {
      return res.status(413).json({
        error: "Please upload a dataset with 10,000 rows or fewer.",
      });
    }

    const originalColumns = Object.keys(rawRows[0]);

    if (!originalColumns.length) {
      return res.status(422).json({
        error: "No columns were found in this file.",
      });
    }

    const columns = [];
    const usedNames = new Set();

    originalColumns.forEach((original, index) => {
      let name = cleanColumnName(original, index);
      const base = name;
      let suffix = 2;

      while (usedNames.has(name.toLowerCase())) {
        name = `${base}_${suffix++}`;
      }

      usedNames.add(name.toLowerCase());

      columns.push({
        original,
        name,
        type: inferType(rawRows.map((row) => row[original])),
      });
    });

    const db = new SQL.Database();

    const definitions = columns
      .map(
        (column) =>
          `${quoteIdentifier(column.name)} ${column.type}`
      )
      .join(", ");

    db.run(`CREATE TABLE dataset (${definitions})`);

    const placeholders = columns.map(() => "?").join(", ");
    const insert = db.prepare(
      `INSERT INTO dataset VALUES (${placeholders})`
    );

    for (const row of rawRows) {
      const values = columns.map((column) => {
        const value = row[column.original];

        if (value === "" || value === null || value === undefined) {
          return null;
        }

        if (column.type === "REAL") {
          return Number(value);
        }

        return String(value);
      });

      insert.run(values);
    }

    insert.free();

    // Keep only the latest three datasets in this server instance.
    if (datasets.size >= 3) {
      const oldestId = datasets.keys().next().value;
      datasets.get(oldestId)?.db.close();
      datasets.delete(oldestId);
    }

    const id = crypto.randomUUID();

    datasets.set(id, {
      db,
      filename: req.file.originalname,
      columns,
      rowCount: rawRows.length,
    });

    res.json({
      success: true,
      datasetId: id,
      filename: req.file.originalname,
      rowCount: rawRows.length,
      columns: columns.map((column) => ({
        name: column.name,
        originalName: column.original,
        type: column.type,
      })),
      preview: rawRows.slice(0, 8),
    });
  } catch (error) {
    console.error("Upload error:", error);
    res.status(500).json({
      error: "Unable to process this dataset.",
    });
  }
});

// Get dataset preview
app.get("/api/dataset/:id", (req, res) => {
  const dataset = datasets.get(req.params.id);

  if (!dataset) {
    return res.status(404).json({
      error: "Dataset not found. Please upload it again.",
    });
  }

  try {
    const result = dataset.db.exec(
      "SELECT * FROM dataset LIMIT 10"
    );

    const rows = result.length
      ? result[0].values.map((values) =>
          Object.fromEntries(
            result[0].columns.map((column, index) => [
              column,
              values[index],
            ])
          )
        )
      : [];

    res.json({
      success: true,
      filename: dataset.filename,
      rowCount: dataset.rowCount,
      columns: dataset.columns,
      preview: rows,
    });
  } catch (error) {
    res.status(500).json({ error: friendlyError(error) });
  }
});

// Ask a question about the uploaded dataset
app.post("/api/analyze", async (req, res) => {
  try {
    const { datasetId, question } = req.body;

    if (
      !datasetId ||
      typeof question !== "string" ||
      !question.trim()
    ) {
      return res.status(400).json({
        error: "Dataset ID and question are required.",
      });
    }

    const dataset = datasets.get(datasetId);

    if (!dataset) {
      return res.status(404).json({
        error: "Dataset not found. Please upload it again.",
      });
    }

    const schema = dataset.columns
      .map(
        (column) =>
          `${column.name} (${column.type}) - original name: ${column.original}`
      )
      .join("\n");

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: `

You are QueryPilot AI, an expert data analyst.

Generate exactly one read-only SQLite SELECT query
to answer the user's question.

The only available table is named dataset.

IMPORTANT COLUMN RULE:
- Use ONLY the exact SQL column identifiers listed below.
- These identifiers are the actual SQLite column names.
- Never use original Excel column names.
- Never replace underscores with spaces.
- Original names are provided only for understanding.

Available SQL columns:
${schema}

Dataset row count: ${dataset.rowCount}

Rules:
- Return only SQL, without Markdown or explanation.
- Use only the dataset table.
- Never generate INSERT, UPDATE, DELETE, DROP,
  ALTER, CREATE, PRAGMA, or modifying statements.
- Do not generate multiple statements.
- Use clear aliases for calculated columns.
- Limit detailed row results to 100 rows.
- For totals or averages, use appropriate aggregate functions.
- For US state filtering, match state codes as separate
  tokens, not arbitrary substrings.

User question:
${question}
`,
    });

    let sql = response.text.trim()
      .replace(/^```(?:sql)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    // Validate generated SQL before execution.
    const normalized = sql.toLowerCase().trim();

    const forbidden =
      /\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex|trigger|view|union|join)\b/i;
    const selectCount = (sql.match(/\bselect\b/gi) || []).length;

if (
  selectCount !== 1 ||
  /\bsqlite_/i.test(sql)
) {
  return res.status(400).json({
    error: "Unsupported SQL query.",
  });
}
    if (
      !/^select\b/i.test(normalized) ||
      forbidden.test(sql) ||
      !/\bfrom\s+["`]?dataset["`]?\b/i.test(sql) ||
      sql.includes(";") ||
      sql.includes("--") ||
      sql.includes("/*")
    ) {
      return res.status(400).json({
        error: "AI generated an unsupported query. Please rephrase your question.",
      });
    }

    if (!/\blimit\b/i.test(sql)) {
      sql += " LIMIT 100";
    }

    const result = dataset.db.exec(sql);

    const queryResult = result.length
      ? {
          columns: result[0].columns,
          rows: result[0].values.map((values) =>
            Object.fromEntries(
              result[0].columns.map((column, index) => [
                column,
                values[index],
              ])
            )
          ),
        }
      : { columns: [], rows: [] };

    res.json({
      success: true,
      question,
      sql,
      result: queryResult,
      chart: {
        recommended:
          queryResult.columns.length >= 2 &&
          queryResult.rows.length > 0,
        xKey: queryResult.columns[0] || null,
        yKey: queryResult.columns[1] || null,
      },
    });
  } catch (error) {
    console.error("Analysis error:", error);
    res.status(500).json({
      error: friendlyError(error),
    });
  }
});

// Upload and request errors
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(413).json({
      error: "File is too large. Maximum size is 5 MB.",
    });
  }

  if (err) {
    return res.status(400).json({
      error: err.message,
    });
  }

  next();
});

const PORT = process.env.PORT || 5000;

async function startServer() {
  SQL = await initSqlJs();

  app.listen(PORT, () => {
    console.log(`QueryPilot AI running on port ${PORT}`);
  });
}

startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
