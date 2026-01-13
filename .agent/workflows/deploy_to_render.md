---
description: Deploy the AI Blog Generator to Render (Free Tier)
---

This guide outlines how to deploy both the Frontend (React/Vite) and Backend (Node.js) of your AI Blog Generator application to Render.com for free.

## Prerequisites
1.  **Push your code to GitHub/GitLab**: Ensure your project is in a repository that Render can access. The repository structure should be:
    - `/ai-article-backend` (Node.js server)
    - `/ai-article-frontend` (React app)

## Step 1: Deploy the Backend (Web Service)

1.  Log in to your [Render Dashboard](https://dashboard.render.com/).
2.  Click **New +** and select **Web Service**.
3.  Connect your GitHub repository.
4.  Configure the service details:
    *   **Name**: `ai-blog-backend` (or similar)
    *   **Root Directory**: `ai-article-backend` (Important!)
    *   **Environment**: `Node`
    *   **Build Command**: `npm install`
    *   **Start Command**: `node server.js`
    *   **Instance Type**: Free
5.  **Environment Variables**:
    *   Scroll down to the "Environment Variables" section.
    *   Add the keys and values from your local `.env` file located in `ai-article-backend/.env`.
    *   Examples:
        *   `OPENAI_API_KEY`: `sk-...`
        *   `GEMINI_API_KEY`: `...`
        *   `GOOGLE_SEARCH_API_KEY`: `...`
        *   `GOOGLE_SEARCH_ENGINE_ID`: `...`
        *   `GOOGLE_SHEET_ID`: `...`
        *   `GOOGLE_SERVICE_ACCOUNT_EMAIL`: `...`
        *   `GOOGLE_PRIVATE_KEY`: `...` (Note: Ensure newlines are handled correctly if pasting manually, typically Render handles specific formatting well, but double check).
    *   **REDIS**: If you are using Redis in the backend, you will also need to create a **Render Redis** instance (New + -> Redis) and add the `REDIS_URL` to your backend environment variables. If you want to skip Redis for now, ensure your code has a fallback or remove the Redis dependency.
6.  Click **Create Web Service**.
7.  **Copy the Backend URL**: Once deployed, you will see a URL like `https://ai-blog-backend.onrender.com`. Copy this!

## Step 2: Deploy the Frontend (Static Site)

1.  Go back to the Render Dashboard.
2.  Click **New +** and select **Static Site**.
3.  Connect the *same* GitHub repository.
4.  Configure the site details:
    *   **Name**: `ai-blog-frontend` (or similar)
    *   **Root Directory**: `ai-article-frontend` (Important!)
    *   **Build Command**: `npm run build`
    *   **Publish Directory**: `dist`
    *   **Instance Type**: Free
5.  **Environment Variables**:
    *   Add a key named `VITE_API_BASE_URL`.
    *   Set the value to your **Backend URL** from Step 1 (e.g., `https://ai-blog-backend.onrender.com`).
    *   *Note: Do not add a trailing slash.*
6.  **Rewrite Rules** (Crucial for React Router):
    *   Go to the "Redirects/Rewrites" tab (or looks for "Rewrites" in settings).
    *   Add a new Rewrite Rule:
        *   **Source**: `/*`
        *   **Destination**: `/index.html`
        *   **Action**: Rewrite
    *   This ensures that if you refresh a page like `/blog/123`, it loads the React app instead of 404ing.
7.  Click **Create Static Site**.

## Step 3: Verification

1.  Wait for the Frontend deployment to finish.
2.  Click the URL provided (e.g., `https://ai-blog-frontend.onrender.com`).
3.  Test the application:
    *   Type a topic.
    *   Check if it fetches search results (this confirms Frontend -> Backend communication).
    *   Generate a blog.

## Troubleshooting

-   **CORS Errors**: If you see CORS errors in the browser console, ensure your Backend `server.js` allows the Frontend URL.
    -   In `server.js`, check the `cors()` configuration.
    -   It might need to be updated to: `app.use(cors({ origin: 'https://ai-blog-frontend.onrender.com' }));` or just `app.use(cors());` for public access.
-   **Build Failures**: Check the logs in Render. Common issues are incorrect Root Directory or missing dependencies.
