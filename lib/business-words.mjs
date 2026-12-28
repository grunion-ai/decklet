const nouns = `backend backhaul biofuel biosimilar blocklist carveout changelog chatbot clawback cobot codebase cyberattack datacenter datastore dealbreaker denylist allowlist dropdown
earnout endodontist explainer frontend heatmap hyperscaler infographic influencer leaderboard livestream longlist microgrid microservice mockup pageview payor pedodontist prescriber prosthodontist qubit rebrand reinsurer roadmap rollout rollup screencast signup sparkline spinoff standup submarket subprocessor subsegment superset swimlane timeframe tokenizer
tooltip touchpoint treemap upsell whitepaper wireframe workstream`;
const others = `accretive adjacencies agentic agritech agtech annualize anonymization anonymize anonymized antidilution async autocomplete autocompletes autosave autoscale autoscales autoscaling
benchmarking biologics checkboxes cleanroom cleantech clickthrough cobranded cobranding commoditization commoditize commoditized coworking crowdsource crowdsourced crowdsourcing cryptographic
cryptojacking customizable cybersecurity decarbonization decarbonize decarbonized deduplicate deduplicated deduplication deidentification deidentified deprioritize deprioritized deskless devops
devsecops dilutive disintermediate disintermediation drayage dropship dropshipping ecommerce edtech embeddings endodontic endodontics exfiltrate exfiltrated exfiltration fabless failover fintech fintechs
formulary freemium frontline gamification gamify geofence geofencing geolocation geospatial healthtech hotdesking hyperlocal hyperscale ideation immunotherapy impactful incentivize incentivized
incentivizes inferencing infosec insource insourced insourcing insurtech insurtechs intermodal kanban learnings lidar livestreaming martech medtech middleware multiagent multibillion multimillion multimodal
multisided multisite multistate multistep multitenancy multitenant multiunit nearshoring noncash noncore nondilutive observability offboard offboarded offboarding omnichannel onboarded onboarding
operationalize operationalized operationalizing palletized passwordless paywalled performant periodontic personalization photonic photonics photovoltaics preseed productize productized proptech
prosthodontic prosthodontics proteomics pseudonymized rebranded rebranding remarketing renewables reprioritize reprioritized reshore reshoring reskill reskilled reskilling retarget retargeted
retargeting scalable screenshare securitization securitize securitized serverless storyboarding telehealth telematics telemedicine templated templating timebox timeboxed timeboxing tokenization
tokenize tokenized underperform underperformance underperformed underperforming underperforms unlevered unvested upgradable upselling upskill upskilled upskilling uptime vectorized virtualized walkthrough walkthroughs wearables
whiteboarding whitespace wireframing`;
export const BUSINESS = [...nouns.split(/\s+/).map(w => w + '/robot'), ...others.split(/\s+/)];
