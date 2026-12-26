import { serveTestLogin } from "./server.mjs";

const port = Number(process.env.PORT ?? 4180);
serveTestLogin()
  .on("error", (error) => {
    console.error(
      error.code === "EADDRINUSE"
        ? `Port ${port} is taken. Choose another one: PORT=4181 npm run test-login`
        : error.message,
    );
    process.exitCode = 1;
  })
  // Only this computer can reach it.
  .listen(port, "127.0.0.1", () => {
    console.log(`Test login: http://localhost:${port}  (stop it with Ctrl+C)`);
  });
