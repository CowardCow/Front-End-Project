
import db from './src/db.js';

async function testConnection() {
    try {
        const [result] = await db.query('SELECT 1 AS test');

        console.log('MySQL connection successful!');
        console.log(result);

    } catch (error) {
        console.error('MySQL connection failed:', error.message);

    } finally {
        await db.end();
    }
}

testConnection();
