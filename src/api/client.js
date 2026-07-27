//Storages the website URL
//export const API_BASE_URL = "http://localhost:8000";
export const API_BASE_URL = "https://farmaquin-backend-1uoq.onrender.com";

//When called, gets the value of "token" from localStorage,
// creates the HTTP header object with a JSON adding the Content-Type and options (if existed)
// if token is not null storages it on headers.Authorization for JWT authorization
// if response is ok returns the data sent from backend
export async function apiFetch(endpoint, options = {}) {
    
    const token = localStorage.getItem("token");
    const headers = {...(options.headers || {})
    };
    
    if (!headers.Authorization && token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}${endpoint}`, {...options, headers});
    const contentType = response.headers.get("content-type") || "";
    let data;
    
    if(contentType.includes("application/json")){ 
        data = await response.json()
    } else {
        data = await response.text();
    }

    if (response.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        window.location.reload();
        throw new Error("Sesion expirada.");
    }

    if (!response.ok) {
        if (typeof data === "string") {
            throw new Error(data);
        }

        if (data && typeof data.detail === "string") {
            throw new Error(data.detail);
        }

        if (Array.isArray(data?.detail)) {
            throw new Error(JSON.stringify(data.detail));
        }

        if (data && typeof data.error === "string") {
            throw new Error(data.error);
        }

        throw new Error(JSON.stringify(data));
    }

    return data;
}