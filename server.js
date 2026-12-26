// Relay for Backrooms sync + alt bot control.
// Run:  node server.js        (no packages needed, Node 14+)
const http = require("http");
const fs = require("fs");

const PORT = process.env.PORT || 3000;
const FILE = "rooms.json";
const ALLOWED_CMDS = ["say", "follow", "unfollow", "come", "tp", "jump", "stop", "autoguns", "defend", "form", "cancel"];
const BOT_TTL = 15000;

let rooms = {};
try {
	rooms = JSON.parse(fs.readFileSync(FILE, "utf8"));
} catch (e) {
	rooms = {};
}

const queues = {}; // room -> { rev, list }
const bots = {};   // room -> { name -> { name, tasks, last, since } }
const logs = {};   // room -> { id, list }

function persist() {
	try {
		fs.writeFileSync(FILE, JSON.stringify(rooms));
	} catch (e) {}
}

function reply(res, code, obj) {
	res.writeHead(code);
	res.end(JSON.stringify(obj));
}

function clean(v, n) {
	return String(v == null ? "" : v).slice(0, n);
}

function readBody(req, cb) {
	let body = "";
	req.on("data", (chunk) => {
		body += chunk;
		if (body.length > 20000) req.destroy();
	});
	req.on("end", () => cb(body));
}

const server = http.createServer((req, res) => {
	const url = new URL(req.url, "http://localhost");
	res.setHeader("Content-Type", "application/json");
	const room = clean(url.searchParams.get("room") || "default", 100);

	// ---- map position/rotation/seed ----
	if (url.pathname === "/state") {
		if (req.method === "GET") {
			return reply(res, 200, rooms[room] || { rev: 0 });
		}
		if (req.method === "POST") {
			return readBody(req, (body) => {
				try {
					const d = JSON.parse(body);
					const x = Number(d.x), y = Number(d.y), z = Number(d.z);
					if (![x, y, z].every(Number.isFinite)) throw new Error("bad numbers");
					const prev = rooms[room] || { rev: 0 };
					rooms[room] = {
						x, y, z,
						rot: Number(d.rot) || 0,
						seed: Number(d.seed) || 0,
						rev: prev.rev + 1,
					};
					persist();
					reply(res, 200, rooms[room]);
				} catch (e) {
					reply(res, 400, {});
				}
			});
		}
		return reply(res, 405, {});
	}

	// ---- commands (queue, so none are lost) ----
	if (url.pathname === "/cmd") {
		const q = queues[room] || (queues[room] = { rev: 0, list: [] });
		if (req.method === "GET") {
			const since = Number(url.searchParams.get("since")) || 0;
			return reply(res, 200, { rev: q.rev, cmds: q.list.filter((c) => c.rev > since) });
		}
		if (req.method === "POST") {
			return readBody(req, (body) => {
				try {
					const d = JSON.parse(body);
					const cmd = clean(d.cmd, 20);
					if (!ALLOWED_CMDS.includes(cmd)) throw new Error("bad cmd");
					const rev = Math.max(q.rev + 1, Date.now());
					const item = {
						rev,
						cmd,
						arg: clean(d.arg, 4000),
						target: clean(d.target, 50),
						host: clean(d.host, 50),
					};
					q.list.push(item);
					if (q.list.length > 100) q.list.shift();
					q.rev = rev;
					reply(res, 200, item);
				} catch (e) {
					reply(res, 400, {});
				}
			});
		}
		return reply(res, 405, {});
	}

	// ---- bot heartbeats + bot messages ----
	if (url.pathname === "/bots") {
		const roomBots = bots[room] || (bots[room] = {});
		const roomLogs = logs[room] || (logs[room] = { id: 0, list: [] });
		if (req.method === "GET") {
			const now = Date.now();
			const lastLog = Number(url.searchParams.get("log")) || 0;
			const list = [];
			for (const name of Object.keys(roomBots)) {
				const b = roomBots[name];
				if (now - b.last > BOT_TTL) {
					delete roomBots[name];
					continue;
				}
				list.push({ name: b.name, tasks: b.tasks, up: Math.floor((now - b.since) / 1000) });
			}
			list.sort((a, b) => a.name.localeCompare(b.name));
			return reply(res, 200, {
				bots: list,
				logRev: roomLogs.id,
				logs: roomLogs.list.filter((l) => l.id > lastLog),
			});
		}
		if (req.method === "POST") {
			return readBody(req, (body) => {
				try {
					const d = JSON.parse(body);
					const name = clean(d.name, 50);
					if (!name) throw new Error("no name");
					const tasks = (Array.isArray(d.tasks) ? d.tasks : []).slice(0, 10).map((t) => clean(t, 20));
					const now = Date.now();
					const prev = roomBots[name];
					roomBots[name] = {
						name,
						tasks,
						last: now,
						since: prev && now - prev.last < BOT_TTL ? prev.since : now,
					};
					(Array.isArray(d.notes) ? d.notes : []).slice(0, 5).forEach((n) => {
						roomLogs.id += 1;
						roomLogs.list.push({ id: roomLogs.id, name, note: clean(n, 200) });
						if (roomLogs.list.length > 50) roomLogs.list.shift();
					});
					reply(res, 200, { ok: true });
				} catch (e) {
					reply(res, 400, {});
				}
			});
		}
		return reply(res, 405, {});
	}

	reply(res, 404, {});
});

server.listen(PORT, "0.0.0.0", () => {
	console.log("Relay running on port " + PORT);
});
