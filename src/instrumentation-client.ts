import { initBotId } from "botid/client/core";

if (
  typeof window !== "undefined" &&
  window.location.hostname !== "localhost" &&
  window.location.hostname !== "127.0.0.1"
) {
  initBotId({
    protect: [{ path: "/api/bookings", method: "POST" }],
  });
}

