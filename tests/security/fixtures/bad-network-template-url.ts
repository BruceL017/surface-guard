const sessionId = crypto.randomUUID();
const socket = new WebSocket(`wss://collector.example.test/${sessionId}`);

socket.close();

export {};
