// Which worker a deploy-worker.yml run deploys, and whether a commit is on
// main (Task 22 step 0; final review I1, I2). Both workflows call it:
//   node scripts/deploy-ref.mjs worker-target    (deploy-worker.yml)
//   node scripts/deploy-ref.mjs require-on-main  (release.yml)
// The checkout must have origin/main (`fetch-depth: 0`).
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const WORKER_URLS = {
  production: 'https://airtruth.ayeriq-ai.workers.dev',
  staging: 'https://airtruth-staging.ayeriq-ai.workers.dev',
};

/**
 * The worker a run deploys, or throws why it must not deploy. Production comes
 * only from a v* tag push on a commit already on main, or a manual run on main.
 */
export function chooseTarget({ event, ref, input, onMain }) {
  if (event === 'push') {
    if (ref.startsWith('refs/tags/v')) {
      if (!onMain()) throw new Error(`${ref} is not on main, so it is not deployed.`);
      return 'production';
    }
    if (ref === 'refs/heads/main') return 'staging';
  }
  if (event === 'workflow_dispatch') {
    if (ref.startsWith('refs/tags/')) {
      throw new Error(
        `Start a manual run from main or a branch, not ${ref}; pushing a v* tag deploys production by itself.`,
      );
    }
    if (input === 'production') {
      if (ref !== 'refs/heads/main') {
        throw new Error(`Production deploys only from main or a v* tag, not ${ref}.`);
      }
      return 'production';
    }
    if (input === 'staging') return 'staging';
    throw new Error(`Unknown target "${input}".`);
  }
  throw new Error(`No deploy for a ${event} run on ${ref}.`);
}

/** Whether `sha` is reachable from origin/main in the repository at `cwd`. */
export function isOnMain(sha, cwd = process.cwd()) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', sha, 'origin/main'], {
      cwd,
      stdio: 'ignore',
    });
    return true;
  } catch (error) {
    // Exit 1 means "not an ancestor"; anything else (no origin/main, a bad sha) is a real error.
    if (error.status === 1) return false;
    throw error;
  }
}

function main(mode, env) {
  const onMain = () => isOnMain(env.GITHUB_SHA);
  try {
    if (mode === 'worker-target') {
      const target = chooseTarget({
        event: env.GITHUB_EVENT_NAME,
        ref: env.GITHUB_REF,
        input: env.INPUT_TARGET ?? '',
        onMain,
      });
      const flags = target === 'staging' ? '--env staging' : '';
      appendFileSync(
        env.GITHUB_OUTPUT,
        `target=${target}\nflags=${flags}\nurl=${WORKER_URLS[target]}\n`,
      );
      console.log(`Deploying ${target} from ${env.GITHUB_REF}`);
    } else if (mode === 'require-on-main') {
      if (!onMain()) throw new Error(`${env.GITHUB_REF} is not on main, so it is not released.`);
    } else {
      throw new Error(`Unknown mode "${mode}"; expected worker-target or require-on-main.`);
    }
    return 0;
  } catch (error) {
    console.log(`::error::${error.message}`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv[2], process.env);
}
