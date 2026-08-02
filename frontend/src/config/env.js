const backendUrl = import.meta.env.VITE_BACKEND_URL || "http://localhost:8081";

export const env = {
  backendUrl,
  hoursCloseTicketsAuto: Number(
    import.meta.env.VITE_HOURS_CLOSE_TICKETS_AUTO || 24
  ),
};

export default env;
