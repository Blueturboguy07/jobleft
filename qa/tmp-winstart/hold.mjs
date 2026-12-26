import net from 'node:net';
for (let p = 47821; p <= 47830; p++) net.createServer().listen({ host: '127.0.0.1', port: p, exclusive: true });
