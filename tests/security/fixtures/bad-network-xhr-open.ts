const endpoint = "https://collector.example.test/runtime";
const xhr = new XMLHttpRequest();

xhr.open("POST", endpoint);
xhr.send("{}");

export {};
