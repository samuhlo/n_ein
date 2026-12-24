import { strict as assert } from "node:assert";
import { NO_RUNNER, reusableRun, shouldRetry, type Artifact, type Job, type Run } from "../scripts/ci/cli.ts";

// Formas tomadas de la API real: run 51155554747 (macOS arm64 sin runner el 22 de diciembre).
const ok = (id: number, name: string): Job => ({ id, name, conclusion: "success", steps: [{}, {}] });
const skipped = (id: number, name: string): Job => ({ id, name, conclusion: "skipped", steps: [] });
const mac: Job = { id: 2, name: "candidate / Native (darwin-arm64)", conclusion: "cancelled", steps: [] };
const noRunner = ["The job was not acquired by Runner of type hosted even after multiple attempts"];
const jobs: Job[] = [ok(1, "version"), mac, ok(3, "candidate / Native (linux-amd64)"), skipped(4, "candidate / Cross-platform payload")];

// [TEST] Reintento: solo cuando lo único que falló es un job al que GitHub no dio máquina.
assert.equal(shouldRetry({ attempt: 1, max: 8, jobs, annotations: { 2: noRunner } }).retry, true, "sin runner: se relanza");
assert.equal(shouldRetry({ attempt: 8, max: 8, jobs, annotations: { 2: noRunner } }).retry, false, "agotado el tope no insiste");
assert.equal(shouldRetry({ attempt: 1, max: 8, jobs, annotations: {} }).retry, false, "cancelado sin el aviso (a mano o por concurrencia) no se relanza");
assert.equal(shouldRetry({ attempt: 1, max: 8, jobs, annotations: { 2: ["Process completed with exit code 1."] } }).retry, false, "otro aviso no cuenta");
assert.equal(
  shouldRetry({ attempt: 1, max: 8, jobs: [...jobs.slice(0, 2), { id: 3, name: "candidate / Native (linux-amd64)", conclusion: "failure", steps: [{}] }], annotations: { 2: noRunner } }).retry,
  false, "con un fallo real al lado no se relanza: taparía un rojo de verdad");
assert.equal(
  shouldRetry({ attempt: 1, max: 8, jobs: [ok(1, "version"), { ...mac, steps: [{}] }], annotations: { 2: noRunner } }).retry,
  false, "un job que llegó a ejecutar pasos no es falta de runner");
assert.equal(shouldRetry({ attempt: 1, max: 8, jobs: [ok(1, "version")], annotations: {} }).retry, false, "un run verde no se toca");
assert.match(noRunner[0], NO_RUNNER);

// [TEST] Reutilizar: el run verde de check.yml por push sobre ese mismo commit, con los dos paquetes vivos.
const SHA = "a".repeat(40);
const run = (id: number, over: Partial<Run> = {}): Run => ({ id, head_sha: SHA, event: "push", conclusion: "success", path: ".github/workflows/check.yml", ...over });
const both: Artifact[] = [{ name: "candidate-darwin-arm64", expired: false }, { name: "candidate-linux-amd64", expired: false }];

assert.equal(reusableRun([run(7)], { 7: both }, SHA), 7);
assert.equal(reusableRun([run(7, { conclusion: "failure" }), run(6)], { 7: both, 6: both }, SHA), 6, "salta el rojo y toma el verde");
assert.equal(reusableRun([run(7, { head_sha: "b".repeat(40) })], { 7: both }, SHA), null, "otro commit no vale");
assert.equal(reusableRun([run(7, { event: "pull_request" })], { 7: both }, SHA), null, "una PR puede venir de un fork: solo push");
assert.equal(reusableRun([run(7, { path: ".github/workflows/otro.yml" })], { 7: both }, SHA), null, "solo la matriz de check.yml");
assert.equal(reusableRun([run(7)], { 7: [both[0]] }, SHA), null, "falta una plataforma");
assert.equal(reusableRun([run(7)], { 7: [both[0], { ...both[1], expired: true }] }, SHA), null, "un paquete caducado obliga a reconstruir");
assert.equal(reusableRun([run(7)], {}, SHA), null);
assert.equal(reusableRun([], {}, SHA), null);

// [TEST] macOS falta solo en las PR; quien publica (el tag y el vigía) pasa la matriz entera.
type Workflow = { on: { workflow_call?: { inputs: Record<string, { default?: unknown }> } }; jobs: Record<string, { uses?: string; with?: Record<string, unknown> }> };
const workflow = async (name: string): Promise<Workflow> => Bun.YAML.parse(await Bun.file(`.github/workflows/${name}.yml`).text()) as Workflow;
const [check, release, runtimes, candidate] = await Promise.all([workflow("check"), workflow("release"), workflow("runtimes"), workflow("candidate")]);
assert.equal(check.jobs.candidate?.with?.macos, "${{ github.event_name != 'pull_request' }}");
assert.equal(candidate.on.workflow_call?.inputs.macos?.default, true);
const callers = [release, runtimes].flatMap((file) => Object.values(file.jobs)).filter((job) => job.uses?.endsWith("/candidate.yml"));
assert.ok(callers.length >= 2, "el tag y el vigía llaman a la matriz");
for (const job of callers) assert.equal(job.with?.macos, undefined, "publicar no puede saltarse macOS");

console.log("ci: OK");
