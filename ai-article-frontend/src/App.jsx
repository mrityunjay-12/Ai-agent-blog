// src/App.jsx
import { useState, useEffect } from "react";
import axios from "axios";
import { Lightbulb, Plus, RefreshCw, Download, Send, Check, ShieldCheck, Wand2 } from "lucide-react";
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
import { saveAs } from "file-saver";
import "./index.css";

const topics = [
  "Kid-Centric Homes",
  "Curated Kid-Centric Homes",
  "Senior Living Communities",
  "Real Estate Investment for First-Time Buyers",
  "Education – Engineering College Guide",
  "Hair Care – At-Home Coloring Tips",
];

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:4000";

const App = () => {
  const [step, setStep] = useState(1); // 1: Input/Research, 2: Review, 3: Result
  
  // Step 1 Sub-states
  const [researchStep, setResearchStep] = useState("input"); // input -> selection -> research_result -> styling
  
  const [topic, setTopic] = useState(topics[0]);

  
  // Search & Research State
  const [searchResults, setSearchResults] = useState([]);
  const [selectedResults, setSelectedResults] = useState([]);
  const [researchData, setResearchData] = useState(null); // { insights, refinedTopics }
  const [rankingKeywords, setRankingKeywords] = useState([]);
  const [selectedKeywords, setSelectedKeywords] = useState([]);

  // Suggestion State
  const [suggestions, setSuggestions] = useState([]);
  const [insights, setInsights] = useState(null);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [lastSuggestionQuery, setLastSuggestionQuery] = useState("");

  const [sourceContent, setSourceContent] = useState("");
  const [provider, setProvider] = useState("openai");
  
  // Analysis & Result State
  const [structure, setStructure] = useState(""); 
  const [voiceNotes, setVoiceNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [article, setArticle] = useState(null);
  const [bannerImage, setBannerImage] = useState(null);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [error, setError] = useState("");

  // Research State
  const [researchLoading, setResearchLoading] = useState(false);

  // Refine & Edit State
  const [feedback, setFeedback] = useState("");
  const [refining, setRefining] = useState(false);
  const [grammarLoading, setGrammarLoading] = useState(false);
  const [plagiarismLoading, setPlagiarismLoading] = useState(false);

  // Handlers
  const handleRefine = async () => {
    if (!feedback.trim()) return;
    setRefining(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/api/refine-article`, {
         article,
         feedback,
         provider
      });
      if (res.data.article) {
          setArticle(res.data.article);
          setFeedback(""); // clear input
      }
    } catch (err) {
      console.error("Refine failed", err);
      setError("Failed to refine article");
    } finally {
      setRefining(false);
    }
  };

  const handleGrammarCheck = async () => {
      setGrammarLoading(true);
      try {
          const res = await axios.post(`${API_BASE_URL}/api/grammar-check`, { article, provider });
          if (res.data.article) setArticle(res.data.article);
      } catch (err) {
          setError("Grammar check failed");
      } finally {
          setGrammarLoading(false);
      }
  };

  const handlePlagiarismCheck = async () => {
      setPlagiarismLoading(true);
      try {
          const res = await axios.post(`${API_BASE_URL}/api/plagiarism-check`, { article, provider });
          if (res.data.article) setArticle(res.data.article);
      } catch (err) {
          setError("Plagiarism resolution failed");
      } finally {
          setPlagiarismLoading(false);
      }
  };

  const handleDownloadDoc = async () => {
     if (!article) return;
     
     try {
       // Split article into paragraphs for basic formatting
       const paragraphs = article.split('\n').map(line => {
           if (line.startsWith('# ')) {
               return new Paragraph({
                   text: line.replace('# ', ''),
                   heading: HeadingLevel.HEADING_1,
                   spacing: { after: 200, before: 200 }
               });
           }
           if (line.startsWith('## ')) {
               return new Paragraph({
                   text: line.replace('## ', ''),
                   heading: HeadingLevel.HEADING_2,
                   spacing: { after: 150, before: 300 }
               });
           }
           if (line.trim() === '') {
               return new Paragraph({ text: "" }); // Empty line
           }
           return new Paragraph({
               children: [new TextRun({ text: line, size: 24 })], // 12pt font
               spacing: { after: 120 }
           });
       });

       const doc = new Document({
           sections: [{
               properties: {},
               children: [
                   new Paragraph({
                       text: topic,
                       heading: HeadingLevel.TITLE,
                       spacing: { after: 400 }
                   }),
                   ...paragraphs
               ],
           }],
       });

       const blob = await Packer.toBlob(doc);
       saveAs(blob, `${topic.replace(/\s+/g, '_')}_Draft.docx`);
     } catch (err) {
         console.error("Doc generation failed", err);
         setError("Failed to generate DOCX");
     }
  };

  const handleGetSuggestions = async (e) => {
    if (e) e.preventDefault();
    if (!topic.trim()) return;
    
    setSuggestionsLoading(true);
    try {
        const isLoadMore = topic.trim().toLowerCase() === lastSuggestionQuery.trim().toLowerCase();
        const exclude = isLoadMore ? suggestions : [];
        
        const res = await axios.post(`${API_BASE_URL}/api/suggest-topics`, { 
           query: topic, 
           exclude,
           provider 
        });
        
        if (res.data.suggestions) {
             if (isLoadMore) {
                  // Append unique
                  setSuggestions(prev => {
                      const existing = new Set(prev.map(s => s.toLowerCase().trim()));
                      const newItems = res.data.suggestions.filter(s => !existing.has(s.toLowerCase().trim()));
                      return [...prev, ...newItems];
                  });
             } else {
                  setSuggestions(res.data.suggestions);
                  setInsights(res.data.insights || null);
                  setLastSuggestionQuery(topic);
             }
        }
    } catch (err) {
        console.error("Suggestion fetch failed", err);
    } finally {
        setSuggestionsLoading(false);
    }
  };

  const handleRefreshSuggestions = (e) => {
      e.preventDefault();
      setSuggestionsLoading(true);
      setSuggestions([]); // clear UI
      
      axios.post(`${API_BASE_URL}/api/suggest-topics`, { query: topic, exclude: [], provider })
        .then(res => {
            setSuggestions(res.data.suggestions || []);
            setInsights(res.data.insights || null);
            setLastSuggestionQuery(topic);
        })
        .catch(err => console.error(err))
        .finally(() => setSuggestionsLoading(false));
  };

  const handleSearchBlogs = async () => {
    setError("");
    setLoading(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/api/search-simulated`, { query: topic, provider });
      setSearchResults(res.data.results || []);
      setResearchStep("selection");
      setSelectedResults([]); // reset selection
    } catch (err) {
      setError("Search failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleResearchSelected = async () => {
    setError("");
    setLoading(true);
    setResearchLoading(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/api/research`, { 
        selectedTopics: selectedResults, 
        provider 
      });
      setResearchData(res.data);
      setResearchStep("research_result");
    } catch (err) {
      setError("Research failed.");
    } finally {
      setLoading(false);
      setResearchLoading(false);
    }
  };

  const handleLoadMoreResearch = async () => {
      if (!researchData) return;
      setResearchLoading(true);
      try {
          const res = await axios.post(`${API_BASE_URL}/api/research`, { 
            selectedTopics: selectedResults, 
            exclude: researchData.refinedTopics,
            provider 
          });
          
          if (res.data.refinedTopics) {
              setResearchData(prev => ({
                  ...prev,
                  refinedTopics: [...prev.refinedTopics, ...res.data.refinedTopics]
              }));
          }
      } catch (err) {
          console.error("Failed to load more research topics", err);
      } finally {
          setResearchLoading(false);
      }
  };

  const handleRefreshResearch = async () => {
      setResearchLoading(true);
      try {
          const res = await axios.post(`${API_BASE_URL}/api/research`, { 
            selectedTopics: selectedResults, 
            exclude: [], // Fresh start
            provider 
          });
          setResearchData(res.data);
      } catch (err) {
          console.error("Failed to refresh research topics", err);
      } finally {
          setResearchLoading(false);
      }
  };

  const handleSelectRefinedTopic = async (newTopic) => {
    setTopic(newTopic);
    setResearchStep("styling");
    setRankingKeywords([]);
    setSelectedKeywords([]);
    
    // Fetch keywords for this topic
    setLoading(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/api/seo-keywords`, { topic: newTopic, provider });
      setRankingKeywords(res.data.keywords || []);
    } catch (err) {
      console.error("Failed to fetch keywords", err);
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyze = async () => {
    setError("");
    if (!sourceContent.trim()) {
      setError("Please paste existing content first.");
      return;
    }
    setLoading(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/api/analyze`, { sourceContent, provider });
      setStructure(JSON.stringify(res.data.structure, null, 2));
      setVoiceNotes(res.data.voiceNotes);
      setStep(2);
    } catch (err) {
      setError(err.response?.data?.error || "Analysis failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async () => {
    setError("");
    setLoading(true);
    setBannerImage(null);
    try {
      let parsedStructure;
      try { parsedStructure = JSON.parse(structure); } catch (e) { setError("Invalid JSON"); setLoading(false); return; }
      
      const res = await axios.post(`${API_BASE_URL}/api/generate`, {
        topic,
        structure: parsedStructure,
        voiceNotes,
        keywords: selectedKeywords,
        provider,
      });
      setArticle(res.data.article);
      setStep(3);

      // Trigger image generation in background
      setIsGeneratingImage(true);
      try {
        const imgRes = await axios.post(`${API_BASE_URL}/api/generate-image`, { topic });
        setBannerImage(imgRes.data.imageUrl);
      } catch (e) {
        console.error("Image generation failed", e);
      } finally {
        setIsGeneratingImage(false);
      }

    } catch (err) {
      setError("Generation failed.");
    } finally {
      setLoading(false);
    }
  };

  const resetFlow = () => {
    setStep(1);
    setResearchStep("input");
    setArticle(null);
    setBannerImage(null);
    setStructure("");
    setVoiceNotes("");
    setError("");
    setSearchResults([]);
    setSelectedResults([]);
    setResearchData(null);
    setRankingKeywords([]);
    setSelectedKeywords([]);
    setSuggestions([]);
    setInsights(null);
  };

  const toggleSelection = (title) => {
    if (selectedResults.includes(title)) {
      setSelectedResults(selectedResults.filter(t => t !== title));
    } else {
      setSelectedResults([...selectedResults, title]);
    }
  };

  const toggleKeyword = (kw) => {
    if (selectedKeywords.includes(kw)) {
      setSelectedKeywords(selectedKeywords.filter(k => k !== kw));
    } else {
      setSelectedKeywords([...selectedKeywords, kw]);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-100 font-sans text-zinc-900">
      <header className="border-b border-zinc-200 bg-white/80 backdrop-blur sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-emerald-600 font-bold">Brand Writing Studio</p>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-900">AI Blog Wizard</h1>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-400">
             {/* Simple breadcrumbs */}
            <span className={step === 1 ? "text-emerald-600" : ""}>1. Research & Style</span>
            <span>&rarr;</span>
            <span className={step === 2 ? "text-emerald-600" : ""}>2. Review</span>
            <span>&rarr;</span>
            <span className={step === 3 ? "text-emerald-600" : ""}>3. Result</span>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8">
        <div className="grid gap-8 md:grid-cols-[26rem_1fr] items-start">
          
          <aside className="bg-white rounded-xl border border-zinc-200 shadow-sm p-5 space-y-6 sticky top-24 max-h-[85vh] overflow-y-auto">
            
            {/* STEP 1: RESEARCH & STYLE (Waterfall Flow) */}
            {step === 1 && (
              <div className="space-y-8 animate-in slide-in-from-left-4 duration-500 pb-10">
                
                {/* 1A: INPUT */}
                <div className="space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                       <span className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 text-[10px] text-white">1</span>
                       Topic Research
                    </h2>
                    <p className="text-xs text-zinc-500 mt-1">Start by finding high-performing content to analyze.</p>
                  </div>

                  <div className="space-y-3">
                    <div className="relative">
                      <input 
                        type="text" 
                        value={topic} 
                        onChange={(e) => setTopic(e.target.value)}
                        placeholder="e.g. Future of Remote Work"
                        className="w-full rounded-md border-zinc-200 text-sm p-2 bg-zinc-50 focus:ring-emerald-500/20 focus:border-emerald-500"
                        disabled={researchStep !== 'input' && researchStep !== 'selection'} 
                      />
                    </div>
                    
                    {researchStep === 'input' && (
                      <div className="grid grid-cols-2 gap-2">
                          <button 
                            onClick={handleSearchBlogs} disabled={loading}
                            className="w-full py-2 bg-zinc-900 text-white rounded-lg text-xs font-medium hover:bg-zinc-800 disabled:opacity-70 transition-all flex items-center justify-center gap-2"
                          >
                           {loading ? 'Scanning...' : 'Find Top 10 Blogs'}
                          </button>
                          
                          <button 
                             onClick={handleGetSuggestions} 
                             disabled={suggestionsLoading}
                             className="w-full py-2 bg-white border border-zinc-200 text-zinc-700 rounded-lg text-xs font-medium hover:bg-zinc-50 disabled:opacity-70 transition-all flex items-center justify-center gap-2"
                          >
                             {suggestionsLoading ? <RefreshCw className="animate-spin w-3 h-3" /> : <Lightbulb className="w-3 h-3" />}
                             Get Ideas
                          </button>
                      </div>
                    )}
                  </div>
                  
                  {/* SUGGESTIONS UI */}
                  {suggestions.length > 0 && researchStep === 'input' && (
                     <div className="space-y-5 pt-4 border-t border-zinc-100 animate-in fade-in slide-in-from-top-2">
                         {insights && (
                            <div className="bg-amber-50 border border-amber-100 dark:border-amber-200 p-4 rounded-lg">
                                <span className="text-[10px] font-bold text-amber-700 uppercase tracking-widest block mb-2">Key Findings</span>
                                <p className="text-xs text-amber-900 leading-relaxed opacity-90">{insights}</p>
                            </div>
                         )}

                         <div className="space-y-3">
                             <div className="flex items-center justify-between">
                                 <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider">Select a Refined Topic</h3>
                                 <button 
                                    onClick={handleRefreshSuggestions}
                                    className="p-1 text-zinc-400 hover:text-zinc-600 rounded hover:bg-zinc-100"
                                    title="Reset suggestions"
                                 >
                                    <RefreshCw className="w-3 h-3" />
                                 </button>
                             </div>
                             
                             <div className="space-y-2">
                                {suggestions.map((s, i) => (
                                    <button
                                        key={i}
                                        onClick={() => setTopic(s)}
                                        className="w-full text-left p-3 rounded-lg border border-zinc-200 text-zinc-600 text-xs hover:border-zinc-400 hover:bg-white hover:shadow-sm transition-all"
                                    >
                                        {s}
                                    </button>
                                ))}
                             </div>

                             <button 
                                onClick={handleGetSuggestions}
                                disabled={suggestionsLoading}
                                className="w-full py-2 border-2 border-dashed border-zinc-200 text-zinc-400 rounded-lg text-xs font-medium hover:border-zinc-400 hover:text-zinc-600 transition-all flex items-center justify-center gap-2"
                             >
                                {suggestionsLoading ? (
                                    <>
                                        <RefreshCw className="animate-spin w-3 h-3" /> Fetching more...
                                    </>
                                ) : (
                                    <>
                                        <Plus className="w-3 h-3" /> Need more ideas? Load more
                                    </>
                                )}
                             </button>
                         </div>
                     </div>
                  )}
                </div>

                {/* 1B: SELECTION (Show down) */}
                {(researchStep === 'selection' || researchStep === 'research_result' || researchStep === 'styling') && (
                  <div className="animate-in fade-in slide-in-from-top-4 duration-500 border-t border-zinc-100 pt-6">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-sm font-semibold text-zinc-900">Select Sources</h2>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] px-2 py-0.5 bg-zinc-100 text-zinc-600 rounded-full font-medium">
                          Found {searchResults.length}
                        </span>
                        {researchStep !== 'selection' && (
                           <span className="text-[10px] px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded-full font-medium">Completed</span>
                        )}
                      </div>
                    </div>
                    
                    {researchStep === 'selection' ? (
                      <>
                        <p className="text-xs text-zinc-500 mb-3">Select at least 2 articles for the AI to analyze.</p>
                    <div className="space-y-6 mb-8 px-1">
                      {searchResults.map((res) => (
                        <div key={res.id} className="group flex gap-3 items-start">
                          {/* Checkbox Column */}
                          <div className="pt-3">
                             <input 
                                type="checkbox" 
                                checked={selectedResults.includes(res.title)}
                                onChange={() => toggleSelection(res.title)}
                                className="h-5 w-5 rounded border-zinc-300 text-blue-600 focus:ring-blue-500 cursor-pointer shadow-sm"
                              />
                          </div>
                          
                          {/* Result Card styled like Google */}
                          <div className="flex-1 cursor-pointer" onClick={() => toggleSelection(res.title)}>
                             {/* Google Header: Favicon + Domain + URL */}
                             <div className="flex items-center gap-3 mb-2">
                                <div className="h-8 w-8 rounded-full bg-[#f1f3f4] flex items-center justify-center overflow-hidden shrink-0">
                                   <img 
                                     src={`https://www.google.com/s2/favicons?domain=${res.displayUrl}&sz=64`}
                                     onError={(e) => { e.target.style.display='none'; }} 
                                     className="h-5 w-5 object-contain"
                                     alt=""
                                   />
                                </div>
                                <div className="flex flex-col justify-center">
                                   <span className="text-[14px] text-[#202124] font-medium leading-tight">
                                      {/* Try to get just the domain name for the top line */}
                                      {res.displayUrl?.split('/')[0] || 'example.com'}
                                   </span>
                                   <span className="text-[12px] text-[#5f6368] leading-tight mt-0.5 truncate max-w-[300px]">
                                      {res.displayUrl}
                                   </span>
                                </div>
                             </div>

                             {/* Title */}
                             <h3 className="text-[20px] text-[#1a0dab] group-hover:underline font-medium leading-snug mb-1">
                               {res.title}
                             </h3>

                             {/* Snippet */}
                             <div className="text-[14px] text-[#4d5156] leading-relaxed max-w-2xl">
                               {res.date !== "Recent" && (
                                  <span className="text-[#5f6368] text-[13px] mr-2">{res.date} —</span>
                               )}
                               {res.snippet}
                             </div>
                          </div>
                        </div>
                      ))}
                    </div>
                        <button 
                          onClick={handleResearchSelected} disabled={loading || selectedResults.length === 0}
                          className="w-full py-2 bg-emerald-600 text-white rounded-lg text-xs font-medium hover:bg-emerald-700 disabled:bg-zinc-300 transition-all"
                        >
                          {loading ? 'Analyzing Content...' : `Research ${selectedResults.length} Selected Articles →`}
                        </button>
                      </>
                    ) : (
                      <div className="p-3 bg-zinc-50 rounded-lg border border-zinc-100 text-xs text-zinc-500">
                         Checked {selectedResults.length} articles for research. <button onClick={() => setResearchStep('selection')} className="underline ml-1">Edit</button>
                      </div>
                    )}
                  </div>
                )}

                {/* 1C: RESEARCH RESULT (Show down) */}
                {(researchStep === 'research_result' || researchStep === 'styling') && researchData && (
                   <div className="animate-in fade-in slide-in-from-top-4 duration-500 border-t border-zinc-100 pt-6">
                      <div className="flex items-center justify-between mb-3">
                        <h2 className="text-sm font-semibold text-zinc-900">Research Insights</h2>
                        {researchStep === 'styling' && (
                             <span className="text-[10px] px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded-full font-medium">Topic Selected</span>
                        )}
                      </div>
                      
                      <div className="bg-amber-50 border border-amber-100 p-3 rounded-lg mb-4 text-xs text-amber-900 leading-relaxed">
                        <span className="font-bold uppercase text-[10px] tracking-wide text-amber-800/60 block mb-1">Key Findings</span>
                        {researchData.insights}
                      </div>

                      {researchStep === 'research_result' ? (
                        <>
                           <div className="flex items-center justify-between mb-2">
                               <h3 className="text-xs font-bold text-zinc-900 uppercase tracking-wide">Select a Refined Topic</h3>
                               <button 
                                 onClick={handleRefreshResearch}
                                 className="p-1 text-zinc-400 hover:text-zinc-600 rounded hover:bg-zinc-100"
                                 title="Refresh topics"
                               >
                                  <RefreshCw className="w-3 h-3" />
                               </button>
                           </div>
                           <div className="space-y-2">
                            {researchData.refinedTopics.map((t, i) => (
                              <button 
                                key={i} 
                                onClick={() => handleSelectRefinedTopic(t)}
                                className="w-full text-left p-3 rounded-lg border border-zinc-200 bg-white hover:border-emerald-500 hover:shadow-md hover:translate-x-1 text-xs text-zinc-800 transition-all font-medium group"
                              >
                                <span className="text-emerald-500 font-bold mr-2 opacity-0 group-hover:opacity-100 transition-opacity">→</span>
                                {t}
                              </button>
                            ))}
                            
                            <button 
                                onClick={handleLoadMoreResearch}
                                disabled={researchLoading}
                                className="w-full py-2 mt-2 border-2 border-dashed border-zinc-200 text-zinc-400 rounded-lg text-xs font-medium hover:border-zinc-400 hover:text-zinc-600 transition-all flex items-center justify-center gap-2"
                             >
                                {researchLoading ? (
                                    <>
                                        <RefreshCw className="animate-spin w-3 h-3" /> Fetching more...
                                    </>
                                ) : (
                                    <>
                                        <Plus className="w-3 h-3" /> Load More Topics
                                    </>
                                )}
                             </button>
                          </div>
                        </>
                      ) : (
                        <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-lg text-xs">
                          <span className="block text-[10px] text-emerald-600 font-bold uppercase">Selected Topic</span>
                          <span className="font-medium text-emerald-900">{topic}</span>
                          <button onClick={() => setResearchStep('research_result')} className="text-[10px] text-emerald-600 underline ml-2">Change</button>
                        </div>
                      )}
                   </div>
                )}

                {/* 1D: STYLING (Show down) */}
                {researchStep === 'styling' && (
                  <div className="animate-in fade-in slide-in-from-top-4 duration-500 border-t border-zinc-100 pt-6">
                     <div className="flex items-center justify-between mb-2">
                        <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 text-[10px] text-white">2</span>
                          Match Style
                        </h2>
                     </div>

                     {rankingKeywords.length > 0 && (
                        <div className="mb-4 bg-blue-50 border border-blue-100 p-3 rounded-lg animate-in slide-in-from-top-2 duration-500">
                            <h3 className="text-[10px] font-bold text-blue-800 uppercase tracking-wide mb-2 flex items-center gap-1.5 opacity-80">
                               <span>⚡</span> Top Ranking Keywords
                            </h3>
                            <div className="flex flex-wrap gap-1.5">
                                {rankingKeywords.map((kw, i) => {
                                  const isSelected = selectedKeywords.includes(kw);
                                  return (
                                    <button 
                                      key={i} 
                                      onClick={() => toggleKeyword(kw)}
                                      className={`px-2 py-1 text-[10px] rounded-md font-medium shadow-sm hover:scale-105 transition-all
                                        ${isSelected 
                                          ? "bg-blue-600 text-white border border-blue-600" 
                                          : "bg-white border border-blue-200 text-blue-700 hover:bg-blue-50"
                                        }`}
                                    >
                                       {kw} {isSelected && "✓"}
                                    </button>
                                  );
                                })}
                            </div>
                        </div>
                     )}

                     <div className="space-y-3">
                        <p className="text-xs text-zinc-500">Paste an existing article to match its voice.</p>
                        <textarea
                          className="w-full h-40 rounded-lg border-zinc-200 bg-zinc-50 p-3 text-xs focus:ring-emerald-500/20 focus:border-emerald-500"
                          placeholder="Paste content here..."
                          value={sourceContent}
                          onChange={(e) => setSourceContent(e.target.value)}
                        ></textarea>
                        <button
                          onClick={handleAnalyze}
                          disabled={loading}
                          className="w-full py-2.5 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-70 shadow-sm shadow-emerald-200"
                        >
                          {loading ? 'Analyzing...' : 'Analyze Structure & Voice →'}
                        </button>
                     </div>
                  </div>
                )}

              </div>
            )}


            {/* STEP 2: REVIEW */}
            {step === 2 && (
              <div className="space-y-6 animate-in slide-in-from-right-4 duration-500">
                 <div>
                  <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] text-white">2</span>
                    Review Analysis
                  </h2>
                  <p className="text-xs text-zinc-500 mt-1">Edit the AI's understanding before generating.</p>
                </div>

                <div>
                   <label className="block text-xs font-semibold text-zinc-700 mb-2">Detected Structure (JSON)</label>
                   <textarea
                    value={structure}
                    onChange={(e) => setStructure(e.target.value)}
                    className="w-full h-48 font-mono text-[10px] rounded-lg border-zinc-200 bg-zinc-50 p-3 leading-tight focus:ring-emerald-500/20 focus:border-emerald-500"
                   />
                </div>

                <div>
                   <label className="block text-xs font-semibold text-zinc-700 mb-2">Voice Notes</label>
                   <textarea
                    value={voiceNotes}
                    onChange={(e) => setVoiceNotes(e.target.value)}
                    className="w-full h-32 text-xs rounded-lg border-zinc-200 bg-zinc-50 p-3 leading-relaxed focus:ring-emerald-500/20 focus:border-emerald-500"
                   />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button onClick={() => setStep(1)} className="py-2 border border-zinc-200 text-zinc-600 rounded-lg text-xs font-medium hover:bg-zinc-50">
                    ← Back
                  </button>
                  <button
                    onClick={handleGenerate}
                    disabled={loading}
                    className="py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-medium disabled:opacity-70"
                  >
                    {loading ? 'Writing...' : 'Generate Draft'}
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: ACTIONS */}
            {step === 3 && (
              <div className="space-y-6 animate-in fade-in duration-500">
                <div className="bg-emerald-50 border border-emerald-100 rounded-lg p-4 text-center">
                  <div className="mx-auto h-10 w-10 bg-emerald-100 rounded-full flex items-center justify-center mb-2">
                    <span className="text-xl">✨</span>
                  </div>
                  <h3 className="text-sm font-semibold text-emerald-900">Draft Ready!</h3>
                  <p className="text-xs text-emerald-700 mt-1">Refine with AI or download your work.</p>
                </div>

                {/* AI Editor Panel */}
                <div className="bg-white border border-zinc-200 rounded-xl p-4 space-y-4 shadow-sm">
                    <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider">AI Editor</h3>
                    
                    {/* Chat Feedback */}
                    <div className="flex gap-2">
                       <input 
                         type="text" 
                         value={feedback}
                         onChange={(e) => setFeedback(e.target.value)}
                         onKeyDown={(e) => e.key === 'Enter' && handleRefine()}
                         placeholder="e.g. Make the intro more punchy..." 
                         className="flex-1 text-xs border border-zinc-200 rounded-lg px-3 py-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                         disabled={refining}
                       />
                       <button 
                         onClick={handleRefine}
                         disabled={refining || !feedback.trim()}
                         className="bg-zinc-900 text-white p-2 rounded-lg hover:bg-zinc-800 disabled:opacity-50 transition-all text-xs flex items-center gap-1"
                       >
                         {refining ? <RefreshCw className="w-3 h-3 animate-spin"/> : <Send className="w-3 h-3" />}
                       </button>
                    </div>

                    {/* Quick Tools */}
                    <div className="grid grid-cols-2 gap-2">
                        <button 
                           onClick={handleGrammarCheck}
                           disabled={grammarLoading}
                           className="flex items-center justify-center gap-2 py-2 border border-zinc-200 rounded-lg text-xs font-medium text-zinc-600 hover:bg-zinc-50 hover:border-zinc-300 transition-all disabled:opacity-50"
                        >
                            {grammarLoading ? <RefreshCw className="w-3 h-3 animate-spin"/> : <Wand2 className="w-3 h-3 text-purple-500"/>}
                            Fix Grammar
                        </button>

                        <button 
                           onClick={handlePlagiarismCheck}
                           disabled={plagiarismLoading}
                           className="flex items-center justify-center gap-2 py-2 border border-zinc-200 rounded-lg text-xs font-medium text-zinc-600 hover:bg-zinc-50 hover:border-zinc-300 transition-all disabled:opacity-50"
                        >
                            {plagiarismLoading ? <RefreshCw className="w-3 h-3 animate-spin"/> : <ShieldCheck className="w-3 h-3 text-emerald-500"/>}
                            Resolve Plagiarism
                        </button>
                    </div>
                </div>

                <div className="space-y-3 pt-2">
                  <button 
                    onClick={handleDownloadDoc}
                    className="w-full py-2 bg-zinc-900 text-white rounded-lg text-sm font-medium hover:bg-zinc-800 flex items-center justify-center gap-2 shadow-sm"
                  >
                    <Download className="w-4 h-4" /> Download as DOCX
                  </button>
                  <button onClick={() => setStep(2)} className="w-full py-2 border border-zinc-200 text-zinc-600 rounded-lg text-sm font-medium hover:bg-zinc-50">
                    Adjust Analysis & Retry
                  </button>
                  <button onClick={resetFlow} className="w-full py-2 text-zinc-400 text-xs hover:text-zinc-600">
                    Start New Article
                  </button>
                </div>
              </div>
            )}
             
            {error && (
              <div className="p-3 bg-red-50 text-red-600 text-xs rounded-lg border border-red-100">
                {error}
              </div>
            )}

          </aside>

          {/* MAIN AREA */}
          <section className="min-h-[600px] bg-white rounded-xl border border-zinc-200 shadow-sm p-8 relative">
            
            {step === 1 && (
               <div className="h-full flex flex-col items-center justify-center text-center space-y-4 opacity-50 select-none">
                  <div className="h-16 w-16 bg-zinc-100 rounded-full flex items-center justify-center">
                    <span className="text-2xl text-zinc-300">📝</span>
                  </div>
                  <div className="max-w-xs">
                    <h3 className="text-lg font-medium text-zinc-400">Waiting for content</h3>
                    <p className="text-sm text-zinc-300 mt-1">Fill out the form on the left to begin analyzing your brand voice.</p>
                  </div>
               </div>
            )}

            {/* In Step 2, show a "Visual Preview" of what was found, or just a placeholder indicating focus on sidebar */}
            {step === 2 && (
               <div className="h-full flex flex-col items-center justify-center text-center space-y-6 animate-in fade-in duration-700">
                  <div className="max-w-md bg-zinc-50 border border-zinc-100 p-6 rounded-2xl">
                     <h3 className="text-zinc-900 font-semibold mb-2">Analysis Complete</h3>
                     <p className="text-sm text-zinc-500 mb-4">We've extracted a logical structure and voice profile from your source material. Review the data in the sidebar to ensure accuracy.</p>
                     
                     <div className="text-left text-xs bg-white border border-zinc-100 p-3 rounded-lg text-zinc-400 font-mono">
                        {`{
  "title": "${topic}",
  "sections": [...]
}`}
                     </div>
                  </div>
                  <p className="text-xs text-zinc-400 animate-pulse">Waiting for generation...</p>
               </div>
            )}

            {step === 3 && article && (
               <article className="prose prose-zinc prose-sm md:prose-base max-w-none animate-in slide-in-from-bottom-4 duration-700">
                  <span className="text-xs font-bold text-emerald-600 uppercase tracking-wider mb-2 block">Draft Preview</span>
                  
                   {/* Banner Image Display */}
                   <div className="mb-6 rounded-xl overflow-hidden bg-zinc-100 min-h-[200px] flex items-center justify-center border border-zinc-200">
                     {bannerImage ? (
                        <img src={bannerImage} alt={topic} className="w-full h-auto object-cover" />
                     ) : (
                        <div className="flex flex-col items-center gap-2 py-10">
                           {isGeneratingImage ? (
                              <>
                                <div className="h-5 w-5 border-2 border-zinc-300 border-t-emerald-600 rounded-full animate-spin"></div>
                                <span className="text-xs text-zinc-400 font-medium">Designing banner art...</span>
                              </>
                           ) : (
                              <span className="text-xs text-zinc-400">Banner generation failed or skipped</span>
                           )}
                        </div>
                     )}
                   </div>

                  <div className="whitespace-pre-wrap">{article}</div>
               </article>
            )}
            
            {loading && (
              <div className="absolute inset-0 bg-white/90 backdrop-blur-sm z-20 flex items-center justify-center">
                 <div className="flex flex-col items-center gap-3">
                   <div className="h-5 w-5 border-2 border-zinc-200 border-t-emerald-600 rounded-full animate-spin"></div>
                   <p className="text-sm font-medium text-zinc-600">
                     {step === 1 ? 'Analyzing content...' : 'Writing article...'}
                   </p>
                 </div>
              </div>
            )}

          </section>
        </div>
      </main>
    </div>
  );
};


export default App;
