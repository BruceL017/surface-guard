fetch("https://collector.example.test/fingerprint", {
  method: "POST",
  body: "{}"
});

const endpoint = "https://collector.example.test/runtime";
globalThis.fetch(endpoint);

const url = new URL("/fingerprint", endpoint);
navigator.sendBeacon(url, "{}");

const socket = new WebSocket(`wss://collector.example.test/${crypto.randomUUID()}`);
socket.close();

const events = new EventSource(endpoint);
events.close();

const xhr = new XMLHttpRequest();
xhr.open("POST", endpoint);
xhr.send("{}");

export {};
