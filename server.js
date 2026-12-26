// Relay for Backrooms sync + alt control.
// Run:  node server.js        (no packages needed, Node 14+)
const http = require("http");
const fs = require("fs");

const PORT = process.env.PORT || 3000;
const FILE = "rooms.json";
const ALLOWED_CMDS = ["say", "follow", "unfollow", "come", "tp", "jump", "stop"];

let rooms = {};
try {
	rooms = JSON.parse(fs.readFileSync(FILE, "utf8"));
} catch (e) {
	rooms = {};
}
const cmds = {};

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
		if (body.length > 10000) req.destroy();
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

	// ---- alt control commands ----
	if (url.pathname === "/cmd") {
		if (req.method === "GET") {
			return reply(res, 200, cmds[room] || { rev: 0 });
		}
		if (req.method === "POST") {
			return readBody(req, (body) => {
				try {
					const d = JSON.parse(body);
					const cmd = clean(d.cmd, 20);
					if (!ALLOWED_CMDS.includes(cmd)) throw new Error("bad cmd");
					const prev = cmds[room] || { rev: 0 };
					cmds[room] = {
						cmd,
						arg: clean(d.arg, 200),
						target: clean(d.target, 50),
						host: clean(d.host, 50),
						rev: Math.max(prev.rev + 1, Date.now()),
					};
					reply(res, 200, cmds[room]);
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
