if (new URLSearchParams(location.search).has('bugs')) void import('./BugBoard.tsx')
else void import('./main.tsx')
