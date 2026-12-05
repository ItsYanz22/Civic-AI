import { motion } from 'framer-motion';
import './HowItWorks.css';

const STEPS = [
  {
    n: '01',
    title: 'Upload or Select a Document',
    body: 'Upload any government notice, scheme letter, application form (PMAY, PM-KISAN, NSP), or choose from 1-click sample presets.',
  },
  {
    n: '02',
    title: 'Multilingual AI Translation',
    body: 'Complex legalese and administrative jargon are translated into simple, everyday language in English, Hindi, Bengali, or Odia using Gemini or Local Gemma 4.',
  },
  {
    n: '03',
    title: 'Eligibility & Missing Documents',
    body: 'CivicAI instantly determines your eligibility status, extracts required criteria, and highlights any missing certificates before submission.',
  },
  {
    n: '04',
    title: 'Interactive Voice Q&A',
    body: 'Ask follow-up questions naturally using voice dictation (Speech-to-Text) and listen to explanations read aloud (Text-to-Speech) for full accessibility.',
  },
  {
    n: '05',
    title: 'Guidelines Cross-Verification',
    body: 'Cross-reference your completed application directly against official government regulatory guidelines to catch compliance gaps and deadlines.',
  },
];

const cardVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: (i) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.1, duration: 0.5, ease: 'easeOut' }
  })
};

export default function HowItWorks() {
  return (
    <section className="how" id="how">
      <div className="wrap">
        <p className="eyebrow">Procedure</p>
        <h2 className="how-title">Five steps, start to finish</h2>

        <ol className="how-steps">
          {STEPS.map((s, idx) => (
            <motion.li 
              className="how-step" 
              key={s.n}
              custom={idx}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, margin: '-50px' }}
              variants={cardVariants}
              whileHover={{ y: -4, transition: { duration: 0.2 } }}
            >
              <span className="how-n">{s.n}</span>
              <div>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </div>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}
