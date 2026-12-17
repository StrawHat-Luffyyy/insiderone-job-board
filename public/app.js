const list = document.getElementById("jobs");
const savedList = document.getElementById("saved");
const savedEmpty = document.getElementById("saved-empty");
const search = document.getElementById("search");
const errorBox = document.getElementById("error");

let savedIds = new Set();

function describe(job) {
  return `${job.title} at ${job.company}, ${job.location}. Rs ${job.stipend.toLocaleString("en-IN")} a month.`;
}

/** fetch() that throws with the server's error message when the response is not ok. */
async function api(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return res.status === 204 ? null : res.json();
}

function row(job, button) {
  const li = document.createElement("li");
  const text = document.createElement("span");
  text.textContent = describe(job);
  li.append(text, button);
  return li;
}

function button(label, onClick, disabled = false) {
  const b = document.createElement("button");
  b.textContent = label;
  b.disabled = disabled;
  b.addEventListener("click", onClick);
  return b;
}

async function showJobs(query = search.value) {
  const jobs = await api(`/api/jobs?q=${encodeURIComponent(query)}`);
  list.replaceChildren(
    ...jobs.map((job) => {
      const isSaved = savedIds.has(job.id);
      return row(job, button(isSaved ? "Saved" : "Save", () => run(() => saveJob(job.id)), isSaved));
    }),
  );
}

async function showSaved() {
  const jobs = await api("/api/saved");
  savedIds = new Set(jobs.map((j) => j.id));
  savedEmpty.hidden = jobs.length > 0;
  savedList.replaceChildren(...jobs.map((job) => row(job, button("Remove", () => run(() => removeJob(job.id))))));
}

async function saveJob(id) {
  await api("/api/saved", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: id }),
  });
  await refresh();
}

async function removeJob(id) {
  await api(`/api/saved/${encodeURIComponent(id)}`, { method: "DELETE" });
  await refresh();
}

async function refresh() {
  await showSaved(); // first, so the job list knows which buttons say "Saved"
  await showJobs();
}

/** Run an action and show any error on the page instead of failing silently. */
async function run(action) {
  errorBox.textContent = "";
  try {
    await action();
  } catch (err) {
    errorBox.textContent = err.message;
  }
}

search.addEventListener("input", () => run(() => showJobs()));
run(refresh);
