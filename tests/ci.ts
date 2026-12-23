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

console.log("ci: OK");
