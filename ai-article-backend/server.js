// server.js
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import OpenAI from "openai";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { createClient } from "redis";
import { GoogleSpreadsheet } from 'google-spreadsheet';
import { JWT } from 'google-auth-library';


dotenv.config(); // loads .env from this folder

function cleanAndParseJSON(text) {
  const clean = text.replace(/```json/g, "").replace(/```/g, "").trim();
  try {
    return JSON.parse(clean);
  } catch (e) {
    const firstOpen = clean.search(/[\[\{]/);
    if (firstOpen !== -1) {
      const isArray = clean[firstOpen] === '[';
      const lastClose = clean.lastIndexOf(isArray ? ']' : '}');
      if (lastClose > firstOpen) {
        return JSON.parse(clean.slice(firstOpen, lastClose + 1));
      }
    }
    throw e;
  }
}

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

// ---------- MODEL CLIENTS ----------

const openai =
  process.env.OPENAI_API_KEY &&
  new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
  });

const genAI =
  process.env.GEMINI_API_KEY &&
  new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// ---------- REDIS CLIENT ----------

const redisClient = createClient({
    username: 'default',
    password: 'zo9IK9PyLulzD8kElPWvMeYjjNVwQDRD',
    socket: {
        host: 'redis-15357.c279.us-central1-1.gce.cloud.redislabs.com',
        port: 15357
    }
});

redisClient.on("error", (err) => console.log("Redis Client Error", err));
redisClient.on("connect", () => console.log("Connected to Redis"));

(async () => {
  try {
    await redisClient.connect();
  } catch (e) {
    console.warn("Failed to connect to Redis. Caching will be disabled.", e);
  }
})();

async function getCache(key) {
  if (!redisClient.isOpen) return null;
  try {
    const data = await redisClient.get(key);
    return data ? JSON.parse(data) : null;
  } catch (err) {
    console.error("Redis get error:", err);
    return null;
  }
}

async function setCache(key, value, ttl = 3600) {
  if (!redisClient.isOpen) return;
  try {
    await redisClient.setEx(key, ttl, JSON.stringify(value));
  } catch (err) {
    console.error("Redis set error:", err);
  }
}

async function searchGoogle(query) {
  const apiKey = process.env.GOOGLE_SEARCH_API_KEY;
  const cx = process.env.GOOGLE_SEARCH_ENGINE_ID;

  if (!apiKey || !cx) return null;

  try {
    // added num=10 to get 10 results
    // removed sort=date to let Google rank by relevance (SEO)
    const res = await fetch(
      `https://www.googleapis.com/customsearch/v1?key=${apiKey}&cx=${cx}&q=${encodeURIComponent(query)}&num=10`
    );
    if (!res.ok) {
      console.error("Google Search API Error:", await res.text());
      return null;
    }
    const data = await res.json();
    return (data.items || []).map((item, i) => {
      // Try to find a date in metatags
      let date = "Recent";
      if (item.pagemap && item.pagemap.metatags && item.pagemap.metatags.length > 0) {
         const meta = item.pagemap.metatags[0];
         date = meta['article:published_time'] || meta['date'] || meta['pubdate'] || "Recent";
         
         // Format date if it looks like an ISO string
         if (date !== "Recent" && !isNaN(Date.parse(date))) {
            date = new Date(date).toLocaleDateString("en-US", {
              year: 'numeric', month: 'short', day: 'numeric'
            });
         }
      }

      return {
        id: i + 1,
        title: item.title,
        snippet: item.snippet,
        displayUrl: item.displayLink,
        date: date
      };
    });
  } catch (err) {
    console.error("Google Search fetch failed:", err);
    return null;
  }
}

// ---------- SHARED PROMPTS ----------

function structurePrompt(sourceContent) {
  return `
You are an expert blog editor.

Read the article below and extract a clear blog structure.

Return ONLY valid JSON with this shape:

{
  "title": "string",
  "sections": [
    {
      "heading": "string",
      "summary": "2-3 line summary",
      "subpoints": ["bullet", "bullet", "bullet"]
    }
  ]
}

Article:
"""${sourceContent}"""
`;
}

function voicePrompt(sourceContent) {
  return `
You are a writing style analyst.

Read the article below and describe the voice and style in bullet points:

- Tone (formal/informal, warm, authoritative, etc.)
- Sentence style (short/long, simple/complex)
- Vocabulary level
- Point of view
- Pacing & flow
- Typical patterns

Return a short markdown list.

Article:
"""${sourceContent}"""
`;
}

function articlePrompt({ topic, structure, voiceNotes, keywords }) {
  const structureText =
    typeof structure === "string" ? structure : JSON.stringify(structure, null, 2);

  const keywordsText = keywords && keywords.length > 0 
    ? `\nKey SEO keywords to include naturally: ${keywords.join(", ")}\n` 
    : "";

  return `
You are an expert long-form blog writer.

You have:
1) A target topic for a NEW article.
2) A reference content structure (JSON).
3) Brand voice & style notes.
4) A list of SEO keywords to include.

Your job:
- Write a NEW original blog article on the given topic.
- Follow the "spirit" of the structure, but adapt sections for the topic.
- Follow the voice & style notes.
- Integrate the provided SEO keywords naturally into the content.
- DO NOT copy sentences from the original article.
- Aim for 1200–1500 words.
- Use clear H2/H3 headings and subheadings.

Topic:
"${topic}"

Reference structure JSON:
${structureText}

Brand voice & style notes:
${voiceNotes}
${keywordsText}
`;
}

// ---------- OPENAI IMPLEMENTATION ----------

async function analyseStructureOpenAI(content) {
  if (!openai) throw new Error("OPENAI_API_KEY is missing.");
  const prompt = structurePrompt(content);

  const res = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: "You analyse content structure and return clean JSON." },
      { role: "user", content: prompt },
    ],
    temperature: 0.4,
  });

  const text = res.choices[0]?.message?.content?.trim() || "{}";

  try {
    const jsonStart = text.indexOf("{");
    const jsonEnd = text.lastIndexOf("}");
    const jsonString = text.slice(jsonStart, jsonEnd + 1);
    return JSON.parse(jsonString);
  } catch (e) {
    console.warn("OpenAI structure JSON parse failed, returning raw text", e);
    return { raw: text };
  }
}

async function analyseVoiceOpenAI(content) {
  if (!openai) throw new Error("OPENAI_API_KEY is missing.");
  const prompt = voicePrompt(content);

  const res = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: "You analyse writing voice and style." },
      { role: "user", content: prompt },
    ],
    temperature: 0.5,
  });

  return res.choices[0]?.message?.content?.trim() || "";
}

async function generateArticleOpenAI({ topic, structure, voiceNotes, keywords }) {
  if (!openai) throw new Error("OPENAI_API_KEY is missing.");
  const prompt = articlePrompt({ topic, structure, voiceNotes, keywords });

  const res = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: "You write long-form on-brand articles." },
      { role: "user", content: prompt },
    ],
    temperature: 0.7,
  });

  return res.choices[0]?.message?.content?.trim() || "";
}

// ---------- GEMINI IMPLEMENTATION ----------

async function analyseStructureGemini(content) {
  if (!genAI) throw new Error("GEMINI_API_KEY is missing.");
  const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
  const prompt = structurePrompt(content);

  const result = await model.generateContent(prompt);
  const text = result.response.text().trim();

  try {
    const jsonStart = text.indexOf("{");
    const jsonEnd = text.lastIndexOf("}");
    const jsonString = text.slice(jsonStart, jsonEnd + 1);
    return JSON.parse(jsonString);
  } catch (e) {
    console.warn("Gemini structure JSON parse failed, returning raw text", e);
    return { raw: text };
  }
}

async function analyseVoiceGemini(content) {
  if (!genAI) throw new Error("GEMINI_API_KEY is missing.");
  const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
  const prompt = voicePrompt(content);

  const result = await model.generateContent(prompt);
  return result.response.text().trim();
}

async function generateArticleGemini({ topic, structure, voiceNotes, keywords }) {
  if (!genAI) throw new Error("GEMINI_API_KEY is missing.");
  const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
  const prompt = articlePrompt({ topic, structure, voiceNotes, keywords });

  const result = await model.generateContent(prompt);
  return result.response.text().trim();
}

// ---------- API ROUTE ----------

app.post("/api/analyze", async (req, res) => {
  try {
    const { sourceContent, provider = "openai" } = req.body;

    if (!sourceContent) {
      return res.status(400).json({ error: "Source content is required." });
    }

    const useGemini = provider === "gemini";

    // Run analysis in parallel
    const [structure, voiceNotes] = await Promise.all([
      useGemini
        ? analyseStructureGemini(sourceContent)
        : analyseStructureOpenAI(sourceContent),
      useGemini
        ? analyseVoiceGemini(sourceContent)
        : analyseVoiceOpenAI(sourceContent),
    ]);

    res.json({
      provider: useGemini ? "gemini" : "openai",
      structure,
      voiceNotes,
    });
  } catch (err) {
    console.error("Analysis failed:", err);
    res.status(500).json({
      error: "Failed to analyze content",
      details: err.message,
    });
  }
});

app.post("/api/generate", async (req, res) => {
  try {
    const { topic, structure, voiceNotes, keywords, provider = "openai" } = req.body;

    if (!topic || !structure || !voiceNotes) {
      return res.status(400).json({
        error: "Topic, structure, and voiceNotes are required.",
      });
    }

    const useGemini = provider === "gemini";

    const article = useGemini
      ? await generateArticleGemini({ topic, structure, voiceNotes, keywords })
      : await generateArticleOpenAI({ topic, structure, voiceNotes, keywords });

    res.json({
      provider: useGemini ? "gemini" : "openai",
      article,
    });
  } catch (err) {
    console.error("Generation failed:", err);
    res.status(500).json({
      error: "Failed to generate article",
      details: err.message,
    });
  }
});

app.post("/api/search-simulated", async (req, res) => {
  try {
    const { query, provider = "openai" } = req.body;
    const useGemini = provider === "gemini";
    // v4 cache key: relevance sorting (default Google), num=10
    const cacheKey = `search:v4:${provider}:${query}`;

    const cached = await getCache(cacheKey);
    if (cached) {
      console.log("Serving search from cache:", cacheKey);
      return res.json(cached);
    }
    
    // 1. Try Real Google Search
    let results = await searchGoogle(query);

    // 2. Fallback to Simulation
    if (!results) {
      console.log("Falling back to simulated search (no API keys or error)...");
      const prompt = `
        Act as a Google Search Engine. 
        Generate 10 realistic, high-quality, and LATEST blog search result titles, snippets, display URLs, and dates for the query: "${query}".
        
        IMPORTANT:
        - The current date is Jan 2026.
        - Generate results strictly from late 2025 to Jan 2026.
        - Do NOT show old results (e.g. 2023, 2024).
        
        Return ONLY a raw JSON array of objects (no markdown).
        Format:
        [
          { 
            "id": 1, 
            "title": "Blog Title... (Make it sound current and trending)", 
            "snippet": "A realistic meta description snippet...", 
            "displayUrl": "www.example.com › blog › category", 
            "date": "Dec 15, 2025" 
          },
          ...
        ]
      `;

      let text = "";
      if (useGemini) {
        if (!genAI) throw new Error("GEMINI_API_KEY missing");
        const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
        const result = await model.generateContent(prompt);
        text = result.response.text();
      } else {
        if (!openai) throw new Error("OPENAI_API_KEY missing");
        const r = await openai.chat.completions.create({
          model: "gpt-4o-mini",
          messages: [{ role: "user", content: prompt }],
        });
        text = r.choices[0]?.message?.content || "[]";
      }

      // Clean markdown
      results = cleanAndParseJSON(text);
    }
    
    const responseData = { results };
    await setCache(cacheKey, responseData, 3600); // cache for 1 hour
    res.json(responseData);
  } catch (err) {
    console.error("Search simulation failed:", err);
    res.status(500).json({ error: "Search failed" });
  }
});

app.post("/api/research", async (req, res) => {
  try {
    const { selectedTopics, exclude = [], provider = "openai" } = req.body;
    const useGemini = provider === "gemini";

    const excludeText = exclude.length > 0 
      ? `IMPORTANT: Do NOT include these topics: ${exclude.join(", ")}. generate completely DIFFERENT angles.` 
      : "";

    const prompt = `
      You are an expert content strategist.
      User selected these top search results to research:
      ${JSON.stringify(selectedTopics)}

      1. Simulate "reading" these articles. Synthesize the key themes and gaps.
      2. Generate 5 NEW, advanced, high-converting blog topic titles that combine these insights but offer a fresh angle.
      ${excludeText}

      Return ONLY a raw JSON object (no markdown):
      {
        "insights": "A 2-3 sentence summary of the research trends...",
        "refinedTopics": ["Refined Title 1", "Refined Title 2", ..., "Refined Title 5"]
      }
    `;

    let text = "";
    if (useGemini) {
        if (!genAI) throw new Error("GEMINI_API_KEY missing");
        const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
        const result = await model.generateContent(prompt);
        text = result.response.text();
    } else {
        if (!openai) throw new Error("OPENAI_API_KEY missing");
        const r = await openai.chat.completions.create({
           model: "gpt-4o-mini",
           messages: [{ role: "user", content: prompt }],
           temperature: exclude.length > 0 ? 0.9 : 0.7, // Increase variance if excluding
        });
        text = r.choices[0]?.message?.content || "{}";
    }

    const data = cleanAndParseJSON(text);
    res.json(data);
  } catch (err) {
    console.error("Research simulation failed:", err);
    res.status(500).json({ error: "Research failed" });
  }
});

app.post("/api/refine-article", async (req, res) => {
    try {
        const { article, feedback, provider = "openai" } = req.body;
        const useGemini = provider === "gemini";
        
        const prompt = `
          Act as a professional Blog Editor.
          User Feedback: "${feedback}"
          
          Current Article:
          ${article.substring(0, 15000)} // truncate if too long

          Task: Rewrite the article to incorporate the user's feedback. Maintain the markdown structure.
          Return ONLY a raw JSON object (no markdown formatting):
          {
            "article": "The updated article markdown..."
          }
        `;

        let text = "";
        // AI Call Logic (Similar to existing)
        if (useGemini) {
             if (!genAI) throw new Error("GEMINI_API_KEY missing");
             const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
             const result = await model.generateContent(prompt);
             text = result.response.text();
        } else {
             if (!openai) throw new Error("OPENAI_API_KEY missing");
             const r = await openai.chat.completions.create({
                 model: "gpt-4o-mini",
                 messages: [{ role: "user", content: prompt }],
             });
             text = r.choices[0]?.message?.content || "{}";
        }
        
        const data = cleanAndParseJSON(text);
        res.json(data);
    } catch (e) {
        console.error("Refine failed", e);
        res.status(500).json({ error: "Refine failed" });
    }
});

app.post("/api/grammar-check", async (req, res) => {
    try {
        const { article, provider = "openai" } = req.body;
        const useGemini = provider === "gemini";
        
        const prompt = `
          Act as a strict Copy Editor (Grammarly Pro style).
          Task: Fix ALL grammar, spelling, punctuation, and syntax errors in the text below. 
          Do NOT change the tone, voice, or content structure. Just polish it.

          Text:
          ${article.substring(0, 15000)}

          Return ONLY a raw JSON object:
          {
            "article": "The fixed article content..."
          }
        `;
        
        let text = "";
        if (useGemini) {
             const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
             const result = await model.generateContent(prompt);
             text = result.response.text();
        } else {
             const r = await openai.chat.completions.create({
                 model: "gpt-4o-mini",
                 messages: [{ role: "user", content: prompt }],
             });
             text = r.choices[0]?.message?.content || "{}";
        }
        
        const data = cleanAndParseJSON(text);
        res.json(data);
    } catch (e) {
        console.error("Grammar check failed", e);
        res.status(500).json({ error: "Grammar check failed" });
    }
});

app.post("/api/plagiarism-check", async (req, res) => {
    try {
        const { article, provider = "openai" } = req.body;
        const useGemini = provider === "gemini";
        
        // Simulating "check & resolve" by asking AI to rewrite for originality
        const prompt = `
          Act as a Content Originality Expert.
          Task: Rewrite the following article to ensure it is 100% unique and distinct from potential source materials (Anti-Plagiarism).
          - Rephrase generic sentences.
          - Vary sentence structure.
          - Maintain the original meaning and SEO keywords.
          - Keep Markdown formatting.

          Article:
          ${article.substring(0, 15000)}

          Return ONLY a raw JSON object:
          {
             "article": "The usage-safe, original article content..."
          }
        `;
        
        let text = "";
        if (useGemini) {
             const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
             const result = await model.generateContent(prompt);
             text = result.response.text();
        } else {
             const r = await openai.chat.completions.create({
                 model: "gpt-4o-mini",
                 messages: [{ role: "user", content: prompt }],
             });
             text = r.choices[0]?.message?.content || "{}";
        }
        
        const data = cleanAndParseJSON(text);
        res.json(data);
    } catch (e) {
        console.error("Plagiarism check failed", e);
        res.status(500).json({ error: "Plagiarism check failed" });
    }
});

app.post("/api/suggest-topics", async (req, res) => {
  try {
    const { query, exclude = [], provider = "openai" } = req.body;

    if (!query) {
      return res.json({ suggestions: [], insights: "" });
    }
    
    // Include exclude list in cache key to ensure we get fresh results when asking for more
    const cacheKey = `suggest:${provider}:${query}:${JSON.stringify(exclude)}`;
    const cached = await getCache(cacheKey);
    if (cached) {
       console.log("Serving suggestions from cache:", cacheKey);
       return res.json(cached);
    }

    const useGemini = provider === "gemini";
    // If we have excluded topics, we need to be more aggressive about novelty
    const isExcluding = exclude.length > 0;
    const excludeText = isExcluding 
        ? `IMPORTANT: You MUST NOT include any of the following topics (or variations of them): ${exclude.join(", ")}. Provide completely different angles, niche subtopics, or contrarian views.` 
        : "";
    
    const prompt = `
      Act as a Content Strategist.
      Analyze the topic "${query}" and provide:
      1. "insights": A valid 2-3 sentence "Key Findings" summary explain why this topic is trending or relevant right now.
      2. "suggestions": 5 NEW, trending, search-friendly blog topic titles related to "${query}".
      ${excludeText}
      
      Return ONLY a raw JSON object (no markdown formatting):
      {
        "insights": "...",
        "suggestions": ["Topic A", "Topic B", ...]
      }
    `;

    let text = "";

    if (useGemini) {
      if (!genAI) throw new Error("GEMINI_API_KEY is missing.");
      const model = genAI.getGenerativeModel({ 
          model: "gemini-1.5-pro",
          generationConfig: {
              temperature: isExcluding ? 0.9 : 0.7 
          }
      });
      const result = await model.generateContent(prompt);
      text = result.response.text();
    } else {
      if (!openai) throw new Error("OPENAI_API_KEY is missing.");
      const response = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        temperature: isExcluding ? 0.9 : 0.7,
      });
      text = response.choices[0]?.message?.content || "{}";
    }

    let data = { suggestions: [], insights: "" };
    try {
      data = cleanAndParseJSON(text);
      if (Array.isArray(data)) { 
          // Handle case where model might mistakenly return just array
          data = { suggestions: data, insights: "Here are some trending topics based on your search." };
      }
    } catch (e) {
      console.warn("Failed to parse suggestions JSON", e);
      // Fallback
      data = { suggestions: [], insights: "" };
    }

    res.json(data);
    await setCache(cacheKey, data, 3600);
  } catch (err) {
    console.error("Suggestion failed:", err);
    res.json({ suggestions: [], insights: "" });
  }
});

app.post("/api/seo-keywords", async (req, res) => {
  try {
    const { topic, provider = "openai" } = req.body;
    const useGemini = provider === "gemini";

    const prompt = `
      Act as an SEO Specialist.
      Generate 15 high-search-volume, top-ranking SEO keywords for the blog article title: "${topic}".
      Prioritize short-tail keywords (1-3 words) that have high traffic.
      
      Return ONLY a raw JSON array of strings (no markdown).
      Example: ["keyword 1", "keyword 2"]
    `;

    let text = "";
    if (useGemini) {
        if (!genAI) throw new Error("GEMINI_API_KEY missing");
        const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
        const result = await model.generateContent(prompt);
        text = result.response.text();
    } else {
        if (!openai) throw new Error("OPENAI_API_KEY missing");
        const r = await openai.chat.completions.create({
           model: "gpt-4o-mini",
           messages: [{ role: "user", content: prompt }],
        });
        text = r.choices[0]?.message?.content || "[]";
    }

    const keywords = cleanAndParseJSON(text);
    res.json({ keywords });
  } catch (err) {
    console.error("SEO Keywords failed:", err);
    res.status(500).json({ error: "Failed to fetch keywords" });
  }
});

app.post("/api/generate-image", async (req, res) => {
  try {
    const { topic } = req.body;
    if (!openai) return res.status(500).json({ error: "OpenAI API Key missing" });

    const response = await openai.images.generate({
      model: "dall-e-3",
      prompt: `A high-quality, modern, professional blog banner illustration about: "${topic}". 
               Style: Minimalist, clean, vibrant colors, vector art or high-end 3D render. 
               No text, no words, no letters. Wide aspect ratio composition.`,
      n: 1,
      size: "1024x1024", // Standard size, DALL-E 3 supports 1024x1792 but let's stick to square or standard for safety/cost unless specified
      quality: "standard",
    });

    res.json({ imageUrl: response.data[0].url });
  } catch (err) {
    console.error("Image generation failed:", err);
    res.status(500).json({ error: "Failed to generate image" });
  }
});

app.post("/api/save-to-sheet", async (req, res) => {
  try {
    const { topic, content, imageUrl } = req.body;
    
    // Check if env vars are present
    if (!process.env.GOOGLE_SHEET_ID || !process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !process.env.GOOGLE_PRIVATE_KEY) {
      return res.status(500).json({ error: "Server missing Google Sheet credentials (GOOGLE_SHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY)." });
    }

    const serviceAccountAuth = new JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });

    const doc = new GoogleSpreadsheet(process.env.GOOGLE_SHEET_ID, serviceAccountAuth);
    await doc.loadInfo();
    
    const sheet = doc.sheetsByIndex[0];
    
    // Add header row if empty (simple check)
    if (sheet.rowCount === 0 || (sheet.headerValues && sheet.headerValues.length === 0)) {
       try {
         await sheet.setHeaderRow(['Date', 'Topic', 'Image URL', 'Content']);
       } catch (e) {
         // ignore if headers exist
       }
    }

    await sheet.addRow({
      'Date': new Date().toISOString(),
      'Topic': topic,
      'Image URL': imageUrl || "N/A",
      'Content': content || ""
    });

    res.json({ success: true, url: `https://docs.google.com/spreadsheets/d/${process.env.GOOGLE_SHEET_ID}` });
  } catch (error) {
    console.error("Sheet error:", error);
    res.status(500).json({ error: "Failed to save to sheet. " + error.message });
  }
});

app.get("/api/test-redis", async (req, res) => {
  try {
    await redisClient.set("test_key", "Redis connection is working!", { EX: 60 });
    const value = await redisClient.get("test_key");
    res.json({ success: true, message: "Read from Redis: " + value });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

const port = process.env.PORT || 4000;
app.listen(port, () => {
  console.log(`AI Article server running on http://localhost:${port}`);
});
