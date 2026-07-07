const endpoint = new URL("/fingerprint", "https://collector.example.test");

navigator.sendBeacon(endpoint, "{}");

export {};
