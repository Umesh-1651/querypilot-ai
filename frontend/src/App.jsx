
import { useState } from "react";
import {
  Upload, Sparkles, Database, FileSpreadsheet, Send,
  LoaderCircle, BarChart3, Table2, Code2, CheckCircle2,
  AlertCircle, RefreshCw, Zap, TrendingUp, Lightbulb,
  Rows3, Columns3
} from "lucide-react";

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend
} from "recharts";

import "./App.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:5000";

const GREEN = "#B8F5C4";
const CHART_COLORS = [
  "#B8F5C4",
  "#78D990",
  "#4CAF70",
  "#D0F7D8",
  "#399B5C",
  "#A5DDB1"
];

const examples = [
  "What is the total revenue?",
  "Which product has the highest sales?",
  "Show sales by region.",
  "What is the average order value?"
];

const formatNumber = (value) => {
  const number = Number(value);

  if (!Number.isFinite(number)) return String(value ?? "—");

  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2
  }).format(number);
};

const isNumeric = (value) =>
  value !== null &&
  value !== undefined &&
  value !== "" &&
  Number.isFinite(Number(value));

function App() {
  const [dataset, setDataset] = useState(null);
  const [preview, setPreview] = useState([]);
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("chart");

  async function uploadFile(file) {
    if (!file) return;

    setError("");
    setResult(null);
    setUploading(true);

    const formData = new FormData();
    formData.append("file", file);

    try {
      const response = await fetch(`${API}/api/upload`, {
        method: "POST",
        body: formData
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Upload failed");
      }

      setDataset(data);
      setPreview(data.preview || []);
      setQuestion("");
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  async function askQuestion(value = question) {
    if (!dataset?.datasetId || !value.trim()) return;

    setQuestion(value);
    setError("");
    setLoading(true);
    setResult(null);

    try {
      const response = await fetch(`${API}/api/analyze`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          datasetId: dataset.datasetId,
          question: value
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Analysis failed");
      }

      setResult(data);
      setActiveTab("chart");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Extract returned SQL results
  const chartData = result?.result?.rows || [];
  const chartKeys = result?.result?.columns || [];

  // Identify numeric columns
  const numericKeys = chartKeys.filter((key) =>
    chartData.some((row) => isNumeric(row[key]))
  );

  // Identify category column
  const categoryKey = chartKeys.find((key) =>
    chartData.some((row) => !isNumeric(row[key]))
  );

  const valueKey = numericKeys.find((key) => key !== categoryKey);

  // Convert chart values into numbers
  const chartRows = chartData.map((row) => {
    const converted = { ...row };

    numericKeys.forEach((key) => {
      converted[key] = Number(row[key]);
    });

    return converted;
  });

  // Automatically choose a chart
  const isTimeBased = categoryKey
    ? /date|time|month|year|day|week/i.test(categoryKey)
    : false;

  const uniqueCategories = categoryKey
    ? new Set(chartData.map((row) => String(row[categoryKey]))).size
    : 0;

  let chartType = "bar";

  if (isTimeBased) {
    chartType = "line";
  } else if (
    categoryKey &&
    valueKey &&
    uniqueCategories >= 2 &&
    uniqueCategories <= 6
  ) {
    chartType = "pie";
  }

  // Build KPI cards
  const metrics = [];

  if (chartData.length === 1) {
    numericKeys.slice(0, 3).forEach((key) => {
      metrics.push({
        label: key,
        value: formatNumber(chartData[0][key]),
        icon: TrendingUp
      });
    });
  } else if (chartData.length > 1) {
    metrics.push({
      label: "Rows returned",
      value: formatNumber(chartData.length),
      icon: Rows3
    });

    metrics.push({
      label: "Columns returned",
      value: formatNumber(chartKeys.length),
      icon: Columns3
    });

    if (valueKey) {
      const highest = Math.max(
        ...chartRows.map((row) => Number(row[valueKey]) || 0)
      );

      metrics.push({
        label: `Highest ${valueKey}`,
        value: formatNumber(highest),
        icon: TrendingUp
      });
    }
  }

  // Generate a simple result-based insight
  let quickInsight = "";

  if (chartData.length > 0 && categoryKey && valueKey) {
    const highestRow = [...chartRows].sort(
      (a, b) => Number(b[valueKey]) - Number(a[valueKey])
    )[0];

    if (highestRow) {
      quickInsight =
        `${highestRow[categoryKey]} has the highest ${valueKey} ` +
        `(${formatNumber(highestRow[valueKey])}) in the returned results.`;
    }
  } else if (chartData.length === 1 && numericKeys.length > 0) {
    quickInsight =
      "Your query returned a single-row numerical summary. " +
      "Review the KPI cards and results table for the calculated values.";
  }

  const renderChart = () => {
    if (!chartData.length || !categoryKey || !valueKey) {
      return (
        <p className="no-chart">
          A chart cannot be generated for this result.
          View the results table for the complete output.
        </p>
      );
    }

    const commonTooltip = {
      contentStyle: {
        background: "#142019",
        border: "1px solid #52765b",
        borderRadius: 10,
        color: "#F0F7F1"
      },
      formatter: (value) => formatNumber(value)
    };

    if (chartType === "pie") {
      return (
        <div className="chart-container">
          <ResponsiveContainer width="100%" height={300}>
            <PieChart>
              <Pie
                data={chartRows}
                dataKey={valueKey}
                nameKey={categoryKey}
                cx="50%"
                cy="48%"
                outerRadius={105}
                paddingAngle={3}
                label={({ name, percent }) =>
                  `${name}: ${(percent * 100).toFixed(0)}%`
                }
              >
                {chartRows.map((row, index) => (
                  <Cell
                    key={`${row[categoryKey]}-${index}`}
                    fill={CHART_COLORS[index % CHART_COLORS.length]}
                  />
                ))}
              </Pie>
              <Tooltip {...commonTooltip} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (chartType === "line") {
      return (
        <div className="chart-container">
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={chartRows}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#26372B"
              />
              <XAxis
                dataKey={categoryKey}
                stroke="#91A397"
                tick={{ fontSize: 11 }}
              />
              <YAxis
                stroke="#91A397"
                tick={{ fontSize: 11 }}
              />
              <Tooltip {...commonTooltip} />
              <Line
                type="monotone"
                dataKey={valueKey}
                stroke={GREEN}
                strokeWidth={3}
                dot={{ fill: GREEN, r: 4 }}
                activeDot={{ r: 7 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      );
    }

    return (
      <div className="chart-container">
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={chartRows}>
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="#26372B"
            />
            <XAxis
              dataKey={categoryKey}
              stroke="#91A397"
              tick={{ fontSize: 11 }}
            />
            <YAxis
              stroke="#91A397"
              tick={{ fontSize: 11 }}
            />
            <Tooltip {...commonTooltip} />
            <Bar
              dataKey={valueKey}
              fill={GREEN}
              radius={[5, 5, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <BarChart3 size={22} />
          </div>

          <div>
            <h2>
              QueryPilot<span> AI</span>
            </h2>
            <small>INTELLIGENT DATA ANALYST</small>
          </div>
        </div>

        <div className="side-label">WORKSPACE</div>

        <div className="side-item active">
          <Database size={17} />
          Data analysis
        </div>

        <div className="side-label">YOUR DATASET</div>

        {dataset ? (
          <div className="dataset-card">
            <FileSpreadsheet size={19} />
            <div>
              <strong>{dataset.filename}</strong>
              <small>
                {dataset.rowCount} rows · {dataset.columns.length} columns
              </small>
            </div>
            <CheckCircle2 size={16} className="success-icon" />
          </div>
        ) : (
          <div className="empty-dataset">
            No dataset uploaded yet.
          </div>
        )}

        <div className="sidebar-bottom">
          <div className="online-dot" />
          <span>AI engine ready</span>
          <span className="version">BETA</span>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <span className="breadcrumb">Workspace / </span>
            <strong>Data analysis</strong>
          </div>

          <div className="top-status">
            <span />
            Powered by Gemini AI
          </div>
        </header>

        <section className="content-area">
          <div className="hero">
            <div className="eyebrow">
              <Sparkles size={14} />
              YOUR AI DATA ANALYST
            </div>

            <h1>
              Make your data
              <br />
              <span>answer back.</span>
            </h1>

            <p>
              Upload a dataset. Ask questions in plain English.
              <br />
              Discover insights without writing SQL yourself.
            </p>
          </div>

          {!dataset && (
            <div className="upload-panel">
              <div className="upload-icon">
                <Upload size={25} />
              </div>

              <h3>Start with your dataset</h3>
              <p>
                Upload a CSV or Excel file to begin exploring.
              </p>

              <label className="upload-button">
                {uploading ? (
                  <LoaderCircle className="spin" size={17} />
                ) : (
                  <Upload size={17} />
                )}

                {uploading ? "Analyzing file..." : "Upload dataset"}

                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  hidden
                  onChange={(e) =>
                    uploadFile(e.target.files?.[0])
                  }
                />
              </label>

              <div className="file-types">
                CSV · XLSX · XLS · MAX 5 MB
              </div>
            </div>
          )}

          {dataset && (
            <>
              <div className="dataset-summary">
                <div className="file-summary">
                  <div className="file-icon">
                    <FileSpreadsheet size={21} />
                  </div>

                  <div>
                    <strong>{dataset.filename}</strong>
                    <small>
                      {dataset.rowCount.toLocaleString()} records ·{" "}
                      {dataset.columns.length} columns
                    </small>
                  </div>
                </div>

                <label className="replace-button">
                  <RefreshCw size={15} />
                  Replace file

                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    hidden
                    onChange={(e) =>
                      uploadFile(e.target.files?.[0])
                    }
                  />
                </label>
              </div>

              <div className="question-panel">
                <div className="question-heading">
                  <div className="question-spark">
                    <Sparkles size={17} />
                  </div>

                  <div>
                    <strong>Ask your data anything</strong>
                    <small>
                      Use natural language. No SQL required.
                    </small>
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    askQuestion();
                  }}
                >
                  <input
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="e.g. Which product generated the highest revenue?"
                  />

                  <button
                    type="submit"
                    disabled={loading || !question.trim()}
                  >
                    {loading ? (
                      <LoaderCircle className="spin" size={18} />
                    ) : (
                      <Send size={17} />
                    )}
                    Analyze
                  </button>
                </form>

                <div className="suggestions">
                  {examples.map((example) => (
                    <button
                      key={example}
                      onClick={() => askQuestion(example)}
                      disabled={loading}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>

              <div className="preview-heading">
                <div>
                  <Table2 size={17} />
                  <strong>Dataset preview</strong>
                </div>
                <span>First {preview.length} rows</span>
              </div>

              <div className="table-wrap preview-table">
                <table>
                  <thead>
                    <tr>
                      {dataset.columns.map((col) => (
                        <th key={col.name}>{col.originalName}</th>
                      ))}
                    </tr>
                  </thead>

                  <tbody>
                    {preview.map((row, i) => (
                      <tr key={i}>
                        {dataset.columns.map((col) => (
                          <td key={col.name}>
                            {String(row[col.originalName] ?? "—")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {error && (
            <div className="error-message">
              <AlertCircle size={17} />
              {error}
            </div>
          )}

          {loading && (
            <div className="loading-panel">
              <LoaderCircle className="spin" size={25} />
              <strong>
                QueryPilot is analyzing your data...
              </strong>
              <span>
                Generating SQL and calculating results
              </span>
            </div>
          )}

          {result && !loading && (
            <section className="results-section">
              <div className="result-title">
                <div>
                  <div className="result-check">
                    <CheckCircle2 size={17} />
                  </div>
                  <strong>Analysis complete</strong>
                </div>

                <span>
                  <Zap size={14} />
                  AI generated
                </span>
              </div>

              <div className="result-question">
                "{result.question}"
              </div>

              {/* KPI cards */}
              {metrics.length > 0 && (
                <div className="metrics-grid">
                  {metrics.map((metric) => {
                    const MetricIcon = metric.icon;

                    return (
                      <div className="metric-card" key={metric.label}>
                        <div className="metric-icon">
                          <MetricIcon size={18} />
                        </div>

                        <div>
                          <span>{metric.label}</span>
                          <strong>{metric.value}</strong>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Quick insight */}
              {quickInsight && (
                <div className="insight-panel">
                  <div className="insight-icon">
                    <Lightbulb size={18} />
                  </div>

                  <div>
                    <strong>Quick insight</strong>
                    <p>{quickInsight}</p>
                  </div>
                </div>
              )}

              <div className="result-tabs">
                <button
                  className={activeTab === "chart" ? "selected" : ""}
                  onClick={() => setActiveTab("chart")}
                >
                  <BarChart3 size={15} />
                  Visualization
                </button>

                <button
                  className={activeTab === "table" ? "selected" : ""}
                  onClick={() => setActiveTab("table")}
                >
                  <Table2 size={15} />
                  Results table
                </button>

                <button
                  className={activeTab === "sql" ? "selected" : ""}
                  onClick={() => setActiveTab("sql")}
                >
                  <Code2 size={15} />
                  Generated SQL
                </button>
              </div>

              <div className="result-card">
                {activeTab === "chart" && (
                  <>
                    {renderChart()}

                    {categoryKey && valueKey && chartData.length > 0 && (
                      <p className="chart-note">
                        {chartType.toUpperCase()} CHART ·{" "}
                        {valueKey} BY {categoryKey}
                      </p>
                    )}
                  </>
                )}

                {activeTab === "table" && (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          {chartKeys.map((key) => (
                            <th key={key}>{key}</th>
                          ))}
                        </tr>
                      </thead>

                      <tbody>
                        {chartData.map((row, i) => (
                          <tr key={i}>
                            {chartKeys.map((key) => (
                              <td key={key}>
                                {String(row[key] ?? "—")}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    {!chartData.length && (
                      <p className="no-chart">
                        No rows returned.
                      </p>
                    )}
                  </div>
                )}

                {activeTab === "sql" && (
                  <pre className="sql-code">
                    {result.sql}
                  </pre>
                )}
              </div>

              <div className="result-footer">
                Query executed against your uploaded dataset · Read-only SQL
              </div>
            </section>
          )}

          <footer>
            QUERY PILOT AI <span>·</span> TURN DATA INTO DECISIONS
          </footer>
        </section>
      </main>
    </div>
  );
}

export default App;
