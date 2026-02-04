"use client";

import React from "react";
import { Header } from "@/components/layout/Header";

const DEFAULT_SEQUENCE = `Open Firefox and perform the following browsing sequence:
1. Navigate to google.com and search for "weather today"
2. Click on the first result
3. Wait 5 seconds
4. Navigate to youtube.com
5. Search for "relaxing music"
6. Click on the first video result
7. Wait 10 seconds
8. Navigate to https://antcpt.com/score_detector/ and report the reCAPTCHA score`;

export default function SequencePage() {
  const [sequence, setSequence] = React.useState(DEFAULT_SEQUENCE);
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  // Load the current sequence on mount
  React.useEffect(() => {
    const loadSequence = async () => {
      try {
        const res = await fetch("/api/instances/browsing-sequence");
        if (res.ok) {
          const data = await res.json();
          setSequence(data.sequence || DEFAULT_SEQUENCE);
        }
      } catch (e) {
        console.error("Error loading sequence:", e);
      } finally {
        setLoading(false);
      }
    };
    loadSequence();
  }, []);

  const saveSequence = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/instances/browsing-sequence", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sequence }),
      });
      if (res.ok) {
        setMessage("Sequence saved successfully!");
      } else {
        setMessage("Failed to save sequence");
      }
    } catch (e) {
      setMessage("Error saving sequence");
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  const resetToDefault = () => {
    setSequence(DEFAULT_SEQUENCE);
    setMessage("Reset to default. Click Save to apply.");
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <Header />
      <main className="flex-1 overflow-auto px-6 pt-6 pb-10">
        <div className="mx-auto max-w-4xl">
          <h1 className="mb-2 text-xl font-medium">Browser Sequence</h1>
          <p className="text-sm text-bytebot-bronze-light-11 mb-6">
            Define the browsing sequence that will be executed when you click &quot;Run Sequence&quot; on any instance.
            This sequence should describe a series of browsing actions for the AI agent to perform.
          </p>

          {loading ? (
            <div className="text-center py-8 text-bytebot-bronze-light-11">
              Loading...
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-bytebot-bronze-light-2 border-bytebot-bronze-light-7 rounded-xl border p-4">
                <label className="block text-sm font-medium mb-2">
                  Browsing Sequence Instructions
                </label>
                <textarea
                  className="w-full h-80 rounded-md border p-3 text-sm font-mono bg-white"
                  value={sequence}
                  onChange={(e) => setSequence(e.target.value)}
                  placeholder="Describe the browsing sequence..."
                />
                <p className="mt-2 text-xs text-bytebot-bronze-light-10">
                  Tip: Include specific URLs, search terms, wait times, and actions. 
                  End with visiting antcpt.com/score_detector to check the reCAPTCHA score.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={saveSequence}
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium rounded-md bg-bytebot-bronze-dark-7 hover:bg-bytebot-bronze-dark-6 text-white disabled:opacity-50 transition"
                >
                  {saving ? "Saving..." : "Save Sequence"}
                </button>
                <button
                  onClick={resetToDefault}
                  className="px-4 py-2 text-sm font-medium rounded-md border border-bytebot-bronze-light-7 hover:bg-bytebot-bronze-light-3 transition"
                >
                  Reset to Default
                </button>
                {message && (
                  <span className={`text-sm ${message.includes("success") ? "text-green-600" : "text-red-600"}`}>
                    {message}
                  </span>
                )}
              </div>

              <div className="mt-8 bg-bytebot-bronze-light-3 rounded-lg p-4">
                <h3 className="text-sm font-medium mb-2">Example Sequences</h3>
                <div className="space-y-3 text-xs text-bytebot-bronze-light-11">
                  <div>
                    <strong>E-commerce browsing:</strong>
                    <pre className="mt-1 p-2 bg-white rounded text-xs overflow-x-auto">
{`Open Firefox and browse like a real user:
1. Go to amazon.com
2. Search for "wireless headphones"
3. Click on the first product
4. Scroll down to read reviews
5. Go back and click on another product
6. Add it to cart
7. Navigate to antcpt.com/score_detector`}
                    </pre>
                  </div>
                  <div>
                    <strong>Social media browsing:</strong>
                    <pre className="mt-1 p-2 bg-white rounded text-xs overflow-x-auto">
{`Open Firefox and simulate social browsing:
1. Go to twitter.com (or x.com)
2. Scroll through the feed for 30 seconds
3. Go to reddit.com
4. Browse r/all for 20 seconds
5. Click on a popular post
6. Navigate to antcpt.com/score_detector`}
                    </pre>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

