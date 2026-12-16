import axios from "axios";
import { env } from "../config/env";

const api = axios.create({
	baseURL: env.backendUrl,
	withCredentials: true,
});

export const openApi = axios.create({
	baseURL: env.backendUrl
});

export default api;
