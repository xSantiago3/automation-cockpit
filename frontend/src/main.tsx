if (import.meta.env.MODE === 'lab') void import('./lab/start');
else void import('./standard');
