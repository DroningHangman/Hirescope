// quick script you can run in Node.js
import { studentData } from './student_data.js';
import fs from 'fs';
//test comment
const updated = studentData.map(s => {
  // create random factors that roughly average to existing score
  const factors = [0.9, 1.0, 1.1].map(f => Math.max(0, Math.min(100, Math.round(Number(s.score) * f + (Math.random()*6 - 3)))));
  return {
    ...s,
    skillsScore: factors[0],
    experienceScore: factors[1],
    achievementsScore: factors[2],
    growthPotentialScore: Math.max(0, Math.min(100, Math.round((factors[0]+factors[1]+factors[2])/3)))
  };
});

fs.writeFileSync('student_data_with_subscores.js',
  `export const studentData = ${JSON.stringify(updated, null, 2)};`
);
