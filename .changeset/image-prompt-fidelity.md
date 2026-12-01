---
"scream-code": patch
---


Image generation keeps the user's own words. The image tool now checks the prompt against the conversation and refuses, before anything is sent, a prompt the assistant padded with its own colours, grids, type sizes or other spec; the assistant is told what it added and calls again with the user's wording. A rewrite still goes through when the user asked for one. After a server or network failure the retry must use the same prompt, so a failed request is no longer quietly shortened.
