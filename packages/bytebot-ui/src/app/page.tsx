"use client";

import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight, 
  Loader2,
  PlusCircle,
  Edit2,
  Globe,
  Hash,
  Database,
  Cpu,
  Check,
  CheckCircle,
  MoreHorizontal,
  Save,
  Copy,
  Trash2,
  Lock,
  Paperclip
} from 'lucide-react';

type ChatMessage = {
  role: 'user' | 'system' | 'assistant';
  text: string;
};

export default function LandingPage() {
  const [step, setStep] = useState<'landing' | 'workspace'>('landing');
  const [intent, setIntent] = useState("");
  const [placeholderText, setPlaceholderText] = useState("");
  const [isDeletingPhrase, setIsDeletingPhrase] = useState(false);
  const [loopNum, setLoopNum] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [executionState, setExecutionState] = useState<'idle' | 'connecting' | 'running' | 'auth_wait'>('idle');
  const [activeSourceTab] = useState('System');
  const [progressStep] = useState(0);
  const [authRequired] = useState<string | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [showSaveToast, setShowSaveToast] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [mounted, setMounted] = useState(false);

  // Mount animation
  useEffect(() => {
    setMounted(true);
  }, []);

  // Typewriter Effect
  useEffect(() => {
    if (step !== 'landing') return;
    const phrases = [
      "Create a customer operations agent",
      "Create a cross-system monitoring agent",
      "Design an autonomous operations workflow"
    ];
    let timer: NodeJS.Timeout;
    const currentPhrase = phrases[loopNum % phrases.length];

    if (isDeletingPhrase) {
      timer = setTimeout(() => {
        setPlaceholderText(currentPhrase.substring(0, placeholderText.length - 1));
      }, 30);
    } else {
      timer = setTimeout(() => {
        setPlaceholderText(currentPhrase.substring(0, placeholderText.length + 1));
      }, 70);
    }

    if (!isDeletingPhrase && placeholderText === currentPhrase) {
      clearTimeout(timer);
      timer = setTimeout(() => setIsDeletingPhrase(true), 2000); 
    } else if (isDeletingPhrase && placeholderText === '') {
      setIsDeletingPhrase(false);
      setLoopNum(loopNum + 1);
    }
    return () => clearTimeout(timer);
  }, [placeholderText, isDeletingPhrase, loopNum, step]);

  const startOnboarding = () => {
    if (!intent.trim() && !placeholderText.trim()) return;
    setIsLoading(true);
    
    const taskDescription = intent.trim() || placeholderText.trim();
    
    setTimeout(() => {
      setStep('workspace');
      setExecutionState('connecting');
      setIsLoading(false);
      
      setChatMessages([
        { role: 'user', text: taskDescription },
        { role: 'system', text: "Agent initialized. Launching execution environment." }
      ]);
    }, 800); 
  };

  const handleRefineIntent = (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const form = e.currentTarget;
      const text = (form.elements.namedItem('refineInput') as HTMLInputElement)?.value;
      if (!text) return;
      setChatMessages(prev => [...prev, { role: 'user', text }]);
      form.reset();
  };

  // Landing Screen - New Hero Design
  if (step === 'landing') {
    if (!mounted) return null;
    
    return (
      <div className="min-h-screen bg-[#050508] text-white flex flex-col items-center justify-center px-6 overflow-hidden relative font-sans">
        
        {/* Dynamic Background Gradients */}
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-600/10 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-indigo-900/10 blur-[150px] rounded-full" />
        <div className="absolute top-[20%] right-[10%] w-[30%] h-[30%] bg-purple-600/5 blur-[100px] rounded-full" />

        {/* Hero Content Container */}
        <div className="relative z-10 max-w-5xl w-full flex flex-col items-center text-center">
          
          {/* The Badge Section */}
          <div className="relative mb-12">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, ease: "easeOut" }}
              className="flex items-center gap-3 bg-white/5 border border-white/10 backdrop-blur-md px-5 py-2.5 rounded-full text-sm md:text-base font-medium"
            >
              <span className="bg-blue-600 px-3 py-0.5 rounded-full text-xs uppercase tracking-wider font-bold">
                This is what you want
              </span>
              <span className="text-gray-400">even though you don&apos;t know it yet</span>
              
              <div className="ml-2 w-5 h-5 flex items-center justify-center relative">
                 <div className="absolute w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
              </div>
            </motion.div>

            {/* ZigZag SVG Path - Arrow pointing to tagline */}
            <svg 
              className="absolute top-full left-1/2 -translate-x-1/2 pointer-events-none" 
              width="400" 
              height="100" 
              viewBox="0 0 400 100" 
              fill="none"
            >
              <motion.path
                d="M200 0 C 250 0, 350 0, 350 25 C 350 50, 50 50, 50 75 C 50 100, 150 100, 190 95"
                stroke="url(#gradient-path)"
                strokeWidth="2"
                strokeDasharray="10 10"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 2, delay: 0.8, ease: "easeInOut" }}
              />
              <motion.path 
                 d="M185 90 L195 95 L185 100"
                 stroke="#3b82f6"
                 strokeWidth="2"
                 strokeLinecap="round"
                 strokeLinejoin="round"
                 initial={{ opacity: 0 }}
                 animate={{ opacity: 1 }}
                 transition={{ delay: 2.8 }}
              />
              <defs>
                <linearGradient id="gradient-path" x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#3b82f6" stopOpacity="0.8" />
                  <stop offset="1" stopColor="#3b82f6" stopOpacity="0.2" />
                </linearGradient>
              </defs>
            </svg>
          </div>

          {/* Main Tagline */}
          <motion.h1 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1, delay: 0.2 }}
            className="text-5xl md:text-7xl lg:text-8xl font-bold tracking-tight mb-6 bg-clip-text text-transparent bg-gradient-to-b from-white to-gray-400 leading-tight"
          >
            Autonomous Internet <br /> Operations
          </motion.h1>

          {/* Description */}
          <motion.p 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1, delay: 0.5 }}
            className="text-lg md:text-xl text-gray-500 max-w-2xl font-light leading-relaxed mb-12"
          >
            Task Agents with responsibilities. They will do work <br className="hidden md:block" />
            continuously, and across systems.
          </motion.p>

          {/* Input Text Box */}
          <motion.div 
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 1 }}
            className="w-full max-w-2xl group"
          >
            <div className="relative bg-[#0d0d12] border border-white/10 rounded-2xl p-4 transition-all duration-300 group-focus-within:border-blue-500/50 group-focus-within:ring-4 group-focus-within:ring-blue-500/10">
              <textarea 
                rows={3}
                className="w-full bg-transparent border-none focus:ring-0 focus:outline-none text-gray-200 placeholder:text-gray-600 resize-none text-lg leading-relaxed"
                placeholder={placeholderText || "Create a customer op..."}
                value={intent}
                onChange={(e) => setIntent(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    startOnboarding();
                  }
                }}
              />
              
              <div className="flex items-center justify-between mt-4 pt-4 border-t border-white/5">
                <button className="p-2 text-gray-500 hover:text-white transition-colors rounded-lg hover:bg-white/5">
                  <Paperclip className="w-5 h-5" />
                </button>
                
                <button 
                  onClick={startOnboarding}
                  disabled={isLoading}
                  className={`p-2.5 rounded-full transition-all duration-300 ${
                    intent.length > 0 || placeholderText.length > 0
                      ? 'bg-white text-black scale-100 hover:bg-gray-200' 
                      : 'bg-white/10 text-gray-500 scale-95 opacity-50'
                  }`}
                >
                  {isLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <ArrowRight className="w-5 h-5" />
                  )}
                </button>
              </div>
            </div>
            <p className="mt-4 text-xs text-gray-600 font-medium tracking-wide uppercase">
              Designed for workflows that span multiple systems
            </p>
          </motion.div>

          {/* Visual Decoration: Floating Elements */}
          <div className="absolute -left-20 top-1/2 -translate-y-1/2 hidden lg:block opacity-10">
            <div className="w-64 h-64 border border-blue-500/30 rounded-full animate-[spin_30s_linear_infinite]" />
          </div>
          <div className="absolute -right-20 top-1/3 hidden lg:block opacity-10">
            <div className="w-48 h-48 border border-purple-500/30 rotate-45 animate-[pulse_15s_ease-in-out_infinite]" />
          </div>

        </div>

        {/* Grid Overlay for Texture */}
        <div 
          className="absolute inset-0 z-0 opacity-[0.02] pointer-events-none" 
          style={{ backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)', backgroundSize: '40px 40px' }} 
        />
      </div>
    );
  }

  // Workspace (Chat Interface)
  if (step === 'workspace') {
    const loopPlan = {
      title: "Communication SLO Monitor",
      sources: [
        { id: 's2', name: "Notion", type: 'reference', status: activeSourceTab === 'Notion' && authRequired ? 'pending' : activeSourceTab === 'Slack' ? 'connected' : 'pending', config: { resource: 'Customer Tiers DB' } },
        { id: 's1', name: "Slack", type: 'dynamic', status: activeSourceTab === 'Slack' && authRequired ? 'pending' : executionState === 'running' ? 'connected' : 'pending', config: { pattern: 'deck_*' } }
      ],
      steps: [
        { id: 1, title: 'Load Customer Tiers', desc: 'Lookup customer tier in Notion database', system: 'Notion', status: progressStep >= 0 ? 'active' : 'pending' },
        { id: 2, title: 'Monitor Channels', desc: 'Watch for new messages in channels matching "deck_*"', system: 'Slack', status: progressStep >= 1 ? 'active' : 'pending' },
        { id: 3, title: 'Enforce SLO', desc: 'Measure response time against Tier thresholds', system: 'Logic', status: progressStep >= 2 ? 'active' : 'pending' },
        { id: 4, title: 'Escalate', desc: 'Flag risk if SLO breached', system: 'System', status: progressStep >= 3 ? 'active' : 'pending' }
      ]
  };

  return (
      <div className="h-screen bg-[#0a0a0a] text-white flex overflow-hidden font-sans">
        
        {/* Left Sidebar: Chat Interface */}
        <aside className="w-80 border-r border-white/5 flex flex-col bg-[#0f0f11] flex-shrink-0 z-20">
          <div className="p-4 border-b border-white/5 h-12 flex items-center">
            <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Conversation</span>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {chatMessages.map((msg, i) => (
                <div key={i} className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] flex-shrink-0 ${msg.role === 'user' ? 'bg-zinc-700' : 'bg-indigo-600'}`}>
                        {msg.role === 'user' ? 'U' : 'P'}
                    </div>
                    <div className={`text-sm p-3 rounded-lg ${msg.role === 'user' ? 'bg-indigo-600/20 border border-indigo-500/20 rounded-tr-none' : 'bg-white/5 rounded-tl-none text-zinc-300'}`}>
                        {msg.text}
                    </div>
                </div>
            ))}
            
            {/* Suggested Actions */}
            <div className="pt-4 flex flex-col gap-2">
                <span className="text-[10px] text-zinc-600 font-medium uppercase tracking-wider">Suggestions</span>
                <button onClick={() => setChatMessages(prev => [...prev, {role:'user', text:'Add another step'}])} className="text-xs text-left text-indigo-400 hover:text-white transition-colors bg-white/5 p-2 rounded-lg border border-white/5 hover:border-white/10 flex items-center gap-2">
                   <PlusCircle size={12}/> Add a step →
                </button>
                <button onClick={() => setChatMessages(prev => [...prev, {role:'user', text:'Refine behavior'}])} className="text-xs text-left text-indigo-400 hover:text-white transition-colors bg-white/5 p-2 rounded-lg border border-white/5 hover:border-white/10 flex items-center gap-2">
                   <Edit2 size={12}/> Refine behavior →
                </button>
                <button onClick={() => setChatMessages(prev => [...prev, {role:'user', text:'Add another system'}])} className="text-xs text-left text-indigo-400 hover:text-white transition-colors bg-white/5 p-2 rounded-lg border border-white/5 hover:border-white/10 flex items-center gap-2">
                   <Globe size={12}/> Add another system →
                </button>
            </div>
          </div>
          <form onSubmit={handleRefineIntent} className="p-4 border-t border-white/5 bg-[#0f0f11]">
             <input name="refineInput" className="w-full bg-black/50 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-600 focus:border-indigo-500 outline-none" placeholder="Message agent..." />
          </form>
        </aside>

        {/* Main Workspace Area */}
        <div className="flex-1 flex flex-col relative min-w-0 bg-[#0a0a0a]">
          
          {/* Top Right Floating Controls */}
          <div className="absolute top-4 right-6 z-50 flex gap-2">
             {isSaved ? (
                 <button 
                    className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-colors shadow-xl shadow-indigo-500/20"
                 >
                    Continue to Operations <ArrowRight size={14}/>
                 </button>
             ) : (
                 <button 
                    onClick={() => { setIsSaved(true); setShowSaveToast(true); setTimeout(() => setShowSaveToast(false), 3000); }}
                    className="flex items-center gap-1.5 px-4 py-2 bg-white text-black hover:bg-zinc-200 rounded-lg text-xs font-bold transition-colors shadow-xl shadow-white/10"
                 >
                    <Save size={14}/> Save Loop
                 </button>
             )}
             
             <div className="relative">
                <button 
                  onClick={() => setHeaderMenuOpen(!headerMenuOpen)} 
                  className="p-2 bg-[#1c1c1e] hover:bg-zinc-800 border border-white/10 rounded-lg text-zinc-300 hover:text-white transition-colors shadow-xl"
                >
                    <MoreHorizontal size={14} />
                </button>
                {headerMenuOpen && (
                  <div className="absolute right-0 top-full mt-2 w-48 bg-[#1c1c1e] border border-white/10 rounded-lg shadow-xl py-1 z-50">
                    <button onClick={() => { setStep('landing'); setChatMessages([]); setExecutionState('idle'); }} className="w-full text-left px-3 py-2 text-xs text-zinc-300 hover:text-white hover:bg-white/5 flex items-center gap-2">
                       <PlusCircle size={12}/> New Loop
                    </button>
                    <button className="w-full text-left px-3 py-2 text-xs text-zinc-300 hover:text-white hover:bg-white/5 flex items-center gap-2">
                       <Copy size={12}/> Duplicate Loop
                    </button>
                    <div className="h-px bg-white/5 my-1" />
                    <button className="w-full text-left px-3 py-2 text-xs text-red-400 hover:bg-white/5 flex items-center gap-2">
                       <Trash2 size={12}/> Delete Loop
                    </button>
                  </div>
                )}
             </div>
          </div>

          {/* Scrollable Right Panel */}
          <div className="flex-1 overflow-y-auto">
             
             <div className="max-w-4xl mx-auto pt-8 pb-20 px-6">
                 
                 {/* Source Flow Indicator */}
                 <div className="mb-4 flex items-center gap-2">
                     {loopPlan.sources.map((src, index) => (
                         <div key={src.id} className="flex items-center gap-2">
                             <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs transition-colors ${
                                 src.status === 'connected' 
                                     ? 'bg-green-900/10 border-green-900/20 text-green-400' 
                                     : src.status === 'pending' && activeSourceTab === src.name
                                        ? 'bg-zinc-800 border-zinc-700 text-white shadow-sm'
                                        : 'bg-zinc-900/50 border-white/5 text-zinc-500'
                             }`}>
                                 {src.name === 'Slack' ? <Hash size={12}/> : src.name === 'Notion' ? <Database size={12}/> : <Globe size={12}/>}
                                 {src.name}
                                 {src.status === 'connected' && <CheckCircle size={10} />}
                                 {src.status !== 'connected' && <div className={`w-1.5 h-1.5 rounded-full ${activeSourceTab === src.name ? 'bg-amber-400 animate-pulse' : 'bg-zinc-700'}`}/>}
                             </div>
                             {(index < loopPlan.sources.length - 1) && <ArrowRight size={12} className="text-zinc-700"/>}
                         </div>
                     ))}
                     <ArrowRight size={12} className="text-zinc-700"/>
                     <button className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-dashed border-white/10 text-xs text-zinc-600 hover:text-zinc-400 hover:border-white/20 transition-colors">
                         <PlusCircle size={12}/> Add another source
                     </button>
                 </div>

                 {/* VM Preview */}
                 <div className="w-full bg-[#0a0a0a] rounded-xl border border-white/10 shadow-2xl relative overflow-hidden mb-8">
                    
                    {/* VM Chrome */}
                    <div className="h-10 bg-[#1c1c1e] flex items-center px-4 gap-4 border-b border-white/5">
                       <div className="flex gap-1.5">
                          <div className="w-2.5 h-2.5 rounded-full bg-zinc-700"/>
                          <div className="w-2.5 h-2.5 rounded-full bg-zinc-700"/>
                          <div className="w-2.5 h-2.5 rounded-full bg-zinc-700"/>
                       </div>
                       <div className="flex-1 flex justify-center">
                           <div className="flex items-center gap-2 text-xs text-zinc-500 font-mono bg-[#111] px-3 py-0.5 rounded border border-white/5">
                              <Lock size={10}/>
                              {activeSourceTab === 'Slack' ? 'app.slack.com' : activeSourceTab === 'Notion' ? 'notion.so' : 'agent.init'}
                           </div>
                       </div>
                       <div className="w-10"></div>
                    </div>

                    {/* Auth Helper */}
                    {authRequired && (
                        <div className="w-full bg-amber-900/20 border-b border-amber-500/20 py-2 text-center transition-all">
                            <span className="text-xs text-amber-200/90 font-medium flex items-center justify-center gap-2">
                                <Lock size={12} />
                                Sign in to {authRequired} to let the agent continue.
                            </span>
                        </div>
                    )}

                    {/* VM Viewport */}
                    <div className="aspect-[16/9] w-full bg-white relative overflow-hidden">
                       {executionState === 'connecting' && (
                          <div className="absolute inset-0 bg-black/80 backdrop-blur-sm z-50 flex flex-col items-center justify-center text-white">
                             <Loader2 className="animate-spin mb-4 text-indigo-500" size={32} />
                             <div className="text-sm font-medium">Booting Agent VM...</div>
        </div>
      )}

                       {/* Simulated Content */}
                       {activeSourceTab === 'Slack' && (
                          <div className="w-full h-full bg-[#1a1d21] text-zinc-300 font-sans relative flex flex-col">
                             {authRequired === 'Slack' ? (
                                <div className="w-full h-full bg-white flex flex-col items-center justify-center p-8 text-black">
                                    <div className="mb-6"><Hash size={48} className="text-[#4A154B]"/></div>
                                    <h1 className="text-3xl font-bold mb-2 tracking-tight">Sign in to Slack</h1>
                                    <p className="text-zinc-500 mb-8 text-sm">We suggest using the <strong>email address you use at work.</strong></p>
                                    <div className="w-full max-w-sm space-y-3">
                                       <input className="w-full border border-gray-300 rounded p-3 text-sm" placeholder="name@work-email.com" />
                                       <button className="w-full py-3 bg-[#4A154B] text-white rounded font-bold hover:bg-[#3f1140] transition-colors shadow-lg">
                                           Sign In with Email
                                       </button>
                                    </div>
                                </div>
                             ) : (
                                <div className="flex flex-1 h-full">
                                    <div className="w-48 border-r border-zinc-700 h-full flex flex-col pt-4 pr-4 pl-4 bg-[#19171D]">
                                       <div className="font-bold text-white mb-4">Workspace</div>
                                       <div className="space-y-1">
                                          <div className="px-2 py-1 bg-[#1164A3] text-white rounded text-sm"># deck_acme</div>
                                          <div className="px-2 py-1 text-zinc-400 text-sm"># deck_globex</div>
                                          <div className="px-2 py-1 text-zinc-400 text-sm"># general</div>
                                       </div>
                                    </div>
                                    <div className="flex-1 flex flex-col">
                                       <div className="border-b border-zinc-700 p-4 font-bold text-white bg-white/5"># deck_acme</div>
                                       <div className="p-6 space-y-6">
                                          <div className="flex gap-3">
                                             <div className="w-9 h-9 rounded bg-zinc-600"/>
                                             <div>
                                                <div className="flex gap-2 items-baseline"><span className="font-bold text-white">Alice (Acme)</span><span className="text-[10px] text-zinc-500">10:42 AM</span></div>
                                                <p className="text-sm text-zinc-300">Hey, having trouble with the API key provisioning.</p>
                                             </div>
                                          </div>
                                       </div>
                                    </div>
                                </div>
                             )}
                          </div>
                       )}
                       {activeSourceTab === 'Notion' && (
                          <div className="w-full h-full bg-white text-black p-0 font-sans relative flex flex-col">
                             {authRequired === 'Notion' ? (
                                 <div className="w-full h-full flex flex-col items-center justify-center p-8">
                                    <div className="mb-6"><Database size={48} className="text-black"/></div>
                                    <h1 className="text-3xl font-bold mb-6 tracking-tight">Log in</h1>
                                    <div className="w-full max-w-sm space-y-3">
                                       <button className="w-full py-2.5 border border-gray-300 rounded flex items-center justify-center gap-2 font-medium hover:bg-gray-50 transition-colors text-sm">
                                          <div className="w-4 h-4 bg-blue-500 rounded-full"></div> Continue with Google
                                       </button>
                                       <button className="w-full py-2.5 border border-gray-300 rounded flex items-center justify-center gap-2 font-medium hover:bg-gray-50 transition-colors text-sm">
                                          <div className="w-4 h-4 bg-black rounded-full"></div> Continue with Apple
                                       </button>
                                    </div>
                                 </div>
                             ) : (
                                 <div className="p-12 relative h-full">
                                    <h1 className="text-4xl font-bold mb-8">Customer Tiers</h1>
                                    <table className="w-full text-left text-sm border-collapse">
                                        <thead>
                                        <tr className="border-b-2 border-gray-100 text-gray-500">
                                            <th className="py-3">Customer</th>
                                            <th className="py-3">Tier</th>
                                            <th className="py-3">SLA</th>
                                        </tr>
                                        </thead>
                                        <tbody>
                                        <tr className="border-b border-gray-100 bg-blue-50">
                                            <td className="py-3 font-medium">Acme Corp</td>
                                            <td className="py-3"><span className="bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full text-xs font-bold">Tier 1</span></td>
                                            <td className="py-3 font-mono">30m</td>
                                        </tr>
                                        <tr className="border-b border-gray-100">
                                            <td className="py-3 font-medium">Globex</td>
                                            <td className="py-3"><span className="bg-gray-100 text-gray-800 px-2 py-0.5 rounded-full text-xs font-bold">Standard</span></td>
                                            <td className="py-3 font-mono">4h</td>
                                        </tr>
                                        </tbody>
                                    </table>
          </div>
                             )}
            </div>
          )}
                       {activeSourceTab === 'System' && (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-950 text-zinc-500 font-mono text-xs">
                              <Loader2 className="animate-spin mb-4 text-indigo-500" size={24} />
                              <div>Initializing System...</div>
                          </div>
                       )}
                    </div>
                 </div>

                 {/* Loop Steps */}
                 <div className="space-y-4">
                     <h2 className="text-xs font-bold text-zinc-500 uppercase tracking-wider mb-4">Loop Steps</h2>
                     {loopPlan.steps.map((step, i) => (
                         <div key={step.id} className={`flex items-start gap-4 p-4 rounded-xl border transition-all duration-500 ${
                             i === progressStep 
                               ? 'bg-zinc-900 border-indigo-500/30 shadow-lg shadow-black/20' 
                               : i < progressStep 
                                 ? 'bg-[#121214] border-white/5 opacity-60' 
                                 : 'bg-[#0f0f11] border-transparent opacity-40'
                         }`}>
                             <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold border mt-0.5 ${
                                 i === progressStep 
                                   ? 'bg-indigo-600 border-indigo-500 text-white animate-pulse' 
                                   : i < progressStep 
                                     ? 'bg-green-900/20 border-green-500/20 text-green-500' 
                                     : 'bg-zinc-800 border-zinc-700 text-zinc-500'
                             }`}>
                                 {i < progressStep ? <Check size={12}/> : i + 1}
                             </div>
                             <div className="flex-1">
                                 <div className="flex items-center gap-3 mb-1">
                                     <h3 className={`text-sm font-medium ${i === progressStep ? 'text-white' : 'text-zinc-400'}`}>{step.title}</h3>
                                     <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] border ${
                                         step.system === 'Slack' ? 'bg-[#4A154B]/10 border-[#4A154B]/20 text-[#E01E5A]' : 
                                         step.system === 'Notion' ? 'bg-zinc-100/5 border-zinc-100/10 text-zinc-300' :
                                         'bg-indigo-500/10 border-indigo-500/20 text-indigo-400'
                                     }`}>
                                         {step.system === 'Slack' ? <Hash size={10}/> : step.system === 'Notion' ? <Database size={10}/> : <Cpu size={10}/>}
                                         {step.system}
                                     </div>
                                 </div>
                                 <p className="text-xs text-zinc-500 leading-relaxed">{step.desc}</p>
                             </div>
                         </div>
                     ))}
                 </div>
             </div>

          </div>

          {/* Toast */}
          {showSaveToast && (
             <div className="absolute top-20 right-6 bg-white text-black px-4 py-2 rounded-lg shadow-2xl flex items-center gap-2 animate-in slide-in-from-top-4 z-50">
                 <CheckCircle size={16} className="text-green-600"/>
                 <span className="text-sm font-medium">Loop saved.</span>
            </div>
          )}
        </div>
      </div>
  );
  }

  return null;
}
