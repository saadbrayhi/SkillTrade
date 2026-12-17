import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";

const git = (args, input) => execFileSync("git", args, {
    input,
    maxBuffer: 128 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
});
const trackedEnv = /(?:^|\/)\.(?:env(?:$|\.(?!example$)[\w.-]+$)|envrc(?:$|\.local$))/;
const privateFile = /\.(?:pem|key|p12|pfx)$/i;
const signatures = [
    ["Resend API key", /\bre_[a-zA-Z0-9]{6,}_[a-zA-Z0-9]{16,}\b/g, "re_[redacted]"],
    ["Supabase secret key", /\b(?:sb_secret_|sbp_)[a-zA-Z0-9_-]{24,}\b/g, "[redacted]"],
    ["JWT-format credential", /\beyJ[a-zA-Z0-9_-]{9,}\.[a-zA-Z0-9_-]{15,}\.[a-zA-Z0-9_-]{30,}\b/g, "eyJ[redacted]"],
    ["GitHub token", /\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{36,})\b/g, "[redacted]"],
    ["AWS access key identifier", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, "[redacted]"],
    ["Private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g, "[redacted]"],
    ["Database connection credential", /\bpostgres(?:ql)?:\/\/[^\s:"'@/]+:[^\s"'@/]+@[^\s"'/?]+/gi, "postgresql://[redacted]"],
    ["Sensitive environment assignment", /^(?:export )?(?:RESEND_API_KEY|RATE_LIMIT_SECRET|CRON_SECRET|UNSPLASH_ACCESS_KEY|SUPABASE_SERVICE_ROLE_KEY)\s*=\s*["']?[^\s"']{16,}/gm, "[redacted]"],
];

function scan(path, data) {
    const findings = new Set();
    if (trackedEnv.test(path) || privateFile.test(path)) findings.add("Sensitive file [redacted]");
    const content = data[0] === 0xff && data[1] === 0xfe ? data.toString("utf16le") : data.toString("utf8");
    for (const [kind, pattern, masked] of signatures) {
        for (const [value] of content.matchAll(pattern)) {
            const placeholder = /(?:placeholder|example|your[_-]|replace[_-]|validation|change[_-]me|xxxx|user:password@)/i.test(value);
            if (!placeholder) findings.add(`${kind} ${masked}`);
        }
    }
    return findings;
}

function history() {
    const objects = git(["rev-list", "--all", "--objects"]).toString().split("\n")
        .filter(line => line.includes(" "))
        .map(line => [line.slice(0, line.indexOf(" ")), line.slice(line.indexOf(" ") + 1)]);
    const info = git(["cat-file", "--batch-check=%(objectname) %(objecttype)"], objects.map(([id]) => id).join("\n") + "\n")
        .toString().trimEnd().split("\n");
    const blobs = objects.filter((_, index) => info[index]?.endsWith(" blob"));
    const batch = git(["cat-file", "--batch"], blobs.map(([id]) => id).join("\n") + "\n");
    let position = 0;
    let total = 0;
    for (const [id, path] of blobs) {
        const end = batch.indexOf(10, position);
        const size = Number(batch.toString("ascii", position, end).split(" ")[2]);
        const findings = scan(path, batch.subarray(end + 1, end + 1 + size));
        position = end + size + 2;
        if (!findings.size) continue;
        const commits = git(["log", "--all", `--find-object=${id}`, "--format=%h", "--", path]).toString().trim().split("\n");
        for (const finding of findings) console.log(`${JSON.stringify(path)} ${finding} (${commits.join(", ")})`);
        total += findings.size;
    }
    return total;
}

try {
    let findings = 0;
    if (process.argv.includes("--history")) {
        findings = history();
    } else {
        const paths = new Set(git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).toString().split("\0").filter(Boolean));
        for (const path of paths) {
            if (!existsSync(path) || !lstatSync(path).isFile()) continue;
            for (const finding of scan(path, readFileSync(path))) {
                console.log(`${JSON.stringify(path)} ${finding}`);
                findings++;
            }
        }
    }
    console.log(`${findings} potential secret finding(s).`);
    process.exitCode = findings ? 1 : 0;
} catch (error) {
    console.error("Secret scan could not complete.", error.code ?? error.name);
    process.exitCode = 2;
}
