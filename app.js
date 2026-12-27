/* ==========================================
   TESTIMONY SOCIAL PLATFORM
   JavaScript Application Engine
   Version 0.1
========================================== */

"use strict";


// ==========================================
// 1. APPLICATION INITIALIZATION
// ==========================================

document.addEventListener("DOMContentLoaded", () => {

    console.log("TESTIMONY Application Started.");

    initializePosts();
    initializeLikes();
    initializeSearch();
    initializeNavigation();
    initializeAICouncil();

});


// ==========================================
// 2. GLOBAL APPLICATION SETTINGS
// ==========================================

const APP_CONFIG = {

    username: "Msafiri",

    storageKey: "testimony_user_posts",

    maximumPosts: 50,

    maximumPostLength: 2000

};


// ==========================================
// 3. GENERAL HELPER FUNCTIONS
// ==========================================

function createElement(tag, className, text) {

    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;

}


function showMessage(container, message, color = "#35b879") {

    let notice = container.querySelector(".app-feedback");

    if (!notice) {

        notice = createElement("p", "app-feedback");

        notice.style.marginTop = "12px";

        notice.style.fontSize = "12px";

        notice.setAttribute("aria-live", "polite");

        container.appendChild(notice);

    }

    notice.style.color = color;

    notice.textContent = message;

}


// ==========================================
// 4. POST MANAGEMENT SYSTEM
// ==========================================

function initializePosts() {

    const postForm = document.getElementById("postForm");

    const postInput = document.getElementById("postText");

    const postsContainer = document.getElementById("postsContainer");

    if (!postForm || !postInput || !postsContainer) {

        console.error("Post system elements not found.");

        return;

    }


    // Load previously saved posts

    loadSavedPosts(postsContainer);


    // Handle new posts

    postForm.addEventListener("submit", function(event) {

        event.preventDefault();

        const content = postInput.value.trim();

        if (content.length === 0) {

            showMessage(postForm, "Please write something first.", "#dc5b5b");

            return;

        }


        if (content.length > APP_CONFIG.maximumPostLength) {

            showMessage(
                postForm,
                "Your post is too long.",
                "#dc5b5b"
            );

            return;

        }


        const newPost = {

            id: Date.now(),

            author: APP_CONFIG.username,

            content: content,

            createdAt: new Date().toISOString(),

            likes: 0

        };


        // Create the post visually

        const postElement = createPostCard(newPost);

        postsContainer.prepend(postElement);


        // Save the post

        savePost(newPost);


        // Reset the input

        postInput.value = "";


        showMessage(postForm, "Your story has been published successfully!");

        console.log("New post published:", newPost);

    });

}


// ==========================================
// 5. CREATE POST CARD
// ==========================================

function createPostCard(post) {

    const article = createElement("article", "post-card");

    article.dataset.postId = String(post.id);


    // Post header

    const header = createElement("div", "post-header");

    const avatar = createElement(
        "div",
        "avatar avatar-blue",
        post.author.charAt(0).toUpperCase()
    );

    const authorInfo = createElement("div", "author-info");

    const authorName = createElement("h3", "", post.author);

    const date = createElement(
        "span",
        "",
        formatPostDate(post.createdAt)
    );


    authorInfo.append(authorName, date);

    header.append(avatar, authorInfo);


    // Post content

    const contentArea = createElement("div", "post-content");

    const paragraph = createElement("p", "", post.content);

    contentArea.appendChild(paragraph);


    // Post actions

    const actions = createElement("div", "post-actions");

    const likeButton = createElement("button", "like-button");

    likeButton.type = "button";

    likeButton.dataset.liked = "false";


    const likeIcon = createElement("span", "like-icon", "♡");

    const likeCount = createElement(
        "span",
        "like-count",
        String(post.likes || 0)
    );

    const likeLabel = createElement("span", "", "Likes");

    likeButton.append(likeIcon, likeCount, likeLabel);


    const category = createElement(
        "span",
        "",
        "Community Story"
    );


    actions.append(likeButton, category);


    // Combine all post sections

    article.append(header, contentArea, actions);

    return article;

}


// ==========================================
// 6. SAVE POSTS USING LOCAL STORAGE
// ==========================================

function getSavedPosts() {

    try {

        const savedData = localStorage.getItem(APP_CONFIG.storageKey);

        if (!savedData) {
            return [];
        }

        const posts = JSON.parse(savedData);

        return Array.isArray(posts) ? posts : [];

    }

    catch (error) {

        console.error("Could not read saved posts:", error);

        return [];

    }

}


function savePost(post) {

    const posts = getSavedPosts();

    posts.unshift(post);


    // Limit storage to the latest 50 posts

    const limitedPosts = posts.slice(
        0,
        APP_CONFIG.maximumPosts
    );


    try {

        localStorage.setItem(
            APP_CONFIG.storageKey,
            JSON.stringify(limitedPosts)
        );

    }

    catch (error) {

        console.error("Could not save post:", error);

    }

}


function loadSavedPosts(container) {

    const savedPosts = getSavedPosts();


    // Insert older posts first, then newer posts

    savedPosts.reverse().forEach(post => {

        const postElement = createPostCard(post);

        container.prepend(postElement);

    });

    console.log(savedPosts.length, "Saved posts loaded.");

}


function formatPostDate(dateString) {

    const date = new Date(dateString);

    if (Number.isNaN(date.getTime())) {
        return "Community Member";
    }

    return "Posted " + date.toLocaleString();

}


// ==========================================
// 7. LIKE MANAGEMENT SYSTEM
// ==========================================

function initializeLikes() {

    const postsContainer = document.getElementById("postsContainer");

    if (!postsContainer) {
        return;
    }


    // Event delegation handles existing
    // and newly created posts.

    postsContainer.addEventListener("click", function(event) {

        const button = event.target.closest(".like-button");

        if (!button || !postsContainer.contains(button)) {
            return;
        }


        const icon = button.querySelector(".like-icon");

        const counter = button.querySelector(".like-count");

        let count = Number(counter.textContent);

        const alreadyLiked = button.dataset.liked === "true";


        if (alreadyLiked) {

            count = Math.max(0, count - 1);

            button.dataset.liked = "false";

            icon.textContent = "♡";

            button.classList.remove("liked");

        }

        else {

            count++;

            button.dataset.liked = "true";

            icon.textContent = "♥";

            button.classList.add("liked");

        }


        counter.textContent = String(count);

    });

}


// ==========================================
// 8. COMMUNITY FEED SEARCH SYSTEM
// ==========================================

function initializeSearch() {

    const searchInput = document.getElementById("feedSearch");

    const postsContainer = document.getElementById("postsContainer");

    if (!searchInput || !postsContainer) {
        return;
    }


    searchInput.addEventListener("input", function() {

        const searchTerm = searchInput.value.toLowerCase().trim();

        const posts = postsContainer.querySelectorAll(".post-card");


        posts.forEach(post => {

            const content = post.textContent.toLowerCase();

            const matches = content.includes(searchTerm);

            post.style.display = matches ? "" : "none";

        });

    });

}


// ==========================================
// 9. NAVIGATION SYSTEM
// ==========================================

function initializeNavigation() {

    const navigationLinks = document.querySelectorAll(".nav-link");

    navigationLinks.forEach(link => {

        link.addEventListener("click", function() {

            navigationLinks.forEach(item => {

                item.classList.remove("active");

            });

            link.classList.add("active");

        });

    });

}


// ==========================================
// 10. AI COUNCIL INTELLIGENCE SYSTEM
// ==========================================

// NOTE:
// This is a rule-based demonstration engine.
// It does not connect to a real AI model.


function identifyTopic(question) {

    const text = question.toLowerCase();


    if (/health|medical|hospital|disease|patient|afya|medicine/.test(text)) {

        return "health";

    }


    if (/technology|software|computer|robot|program|app|device|digital/.test(text)) {

        return "technology";

    }


    if (/study|education|school|student|learning|exam|university|masomo/.test(text)) {

        return "education";

    }


    if (/business|company|market|money|startup|customer|biashara/.test(text)) {

        return "business";

    }


    return "general";

}


// ==========================================
// 11. STRATEGIST AI
// ==========================================

function strategistAnalysis(topic) {

    const advice = {

        technology:

        "Define the problem your technology should solve. Identify the intended users, establish a realistic minimum viable product (MVP), and divide development into measurable milestones.",


        health:

        "Start by identifying the healthcare problem and the people affected. Define the intended impact, involve qualified healthcare professionals, and establish measurable project objectives.",


        education:

        "Break your learning or education goal into smaller objectives. Establish priorities, organize resources, and measure progress through practical exercises and regular evaluations.",


        business:

        "Identify your target customers, understand their needs, and define the value your solution will offer. Develop a realistic business model and measurable objectives.",


        general:

        "Clarify the main objective, identify the resources available, and divide the challenge into smaller manageable steps. Establish priorities and measurable outcomes."

    };


    return advice[topic];

}


// ==========================================
// 12. RESEARCHER AI
// ==========================================

function researcherAnalysis(topic) {

    const advice = {

        technology:

        "Investigate existing solutions, study relevant technical standards, compare available technologies, and identify gaps that your proposed system could address. Support major decisions with reliable technical evidence.",


        health:

        "Examine credible medical and scientific literature. Distinguish established evidence from assumptions, evaluate the available research, and consult qualified healthcare specialists before drawing medical conclusions.",


        education:

        "Compare textbooks, academic publications and reliable learning resources. Identify knowledge gaps and test understanding through practical exercises and independent research.",


        business:

        "Research customer needs, existing competitors, pricing conditions and market demand. Use reliable information rather than relying entirely on assumptions.",


        general:

        "Gather reliable information about the subject, compare different perspectives, identify missing evidence, and verify important claims before making decisions."

    };


    return advice[topic];

}


// ==========================================
// 13. ENGINEER AI
// ==========================================

function engineerAnalysis(topic) {

    const advice = {

        technology:

        "Build a small working prototype first. Define the system architecture, select appropriate tools, separate frontend and backend responsibilities, and test each component independently.",


        health:

        "Document the technical and operational requirements. Consider data protection, equipment reliability, usability and appropriate validation with qualified healthcare professionals.",


        education:

        "Create a practical learning system with clear objectives, exercises, feedback and progress tracking. Test whether each activity improves understanding.",


        business:

        "Convert the idea into a working prototype or service. Test the main features, evaluate operational requirements, and improve the system using actual user feedback.",


        general:

        "Develop a practical model of the proposed solution. Identify the required resources, outline the implementation steps and test the results systematically."

    };


    return advice[topic];

}


// ==========================================
// 14. ETHICS AI
// ==========================================

function ethicsAnalysis(topic) {

    const advice = {

        technology:

        "Consider user privacy, cybersecurity, accessibility and responsible use. Make sure the system does not expose personal information or create unnecessary risks.",


        health:

        "Protect patient confidentiality, obtain appropriate consent, and prioritize patient safety. Medical decisions must remain under qualified healthcare professionals.",


        education:

        "Promote fairness, academic integrity, accessibility and responsible use of educational technology. Protect students' personal information.",


        business:

        "Consider honest communication, customer privacy, fairness, transparency and responsible handling of financial and personal information.",


        general:

        "Evaluate possible negative consequences, respect the people affected, protect confidential information and ensure that decisions are transparent and responsible."

    };


    return advice[topic];

}


// ==========================================
// 15. COUNCIL SUMMARY
// ==========================================

function createCouncilSummary(topic) {

    const summaries = {

        technology:

        "The Council recommends a clearly defined technical problem, evidence-based research, a small working prototype and strong privacy and security considerations.",


        health:

        "The Council recommends evidence-based research, professional healthcare involvement, technical validation and careful protection of patient safety and confidentiality.",


        education:

        "The Council recommends structured learning objectives, credible resources, practical testing and an inclusive learning environment.",


        business:

        "The Council recommends customer research, a tested business model, a functional prototype and transparent business practices.",


        general:

        "The Council recommends a realistic plan supported by reliable information, practical implementation, systematic testing and responsible decision-making."

    };


    return summaries[topic];

}


// ==========================================
// 16. RENDER COUNCIL RESULTS
// ==========================================

function renderCouncilResults(question, topic, output) {

    const responses = [

        {

            name: "STRATEGIST AI",

            role: "Planning and Direction",

            analysis: strategistAnalysis(topic)

        },

        {

            name: "RESEARCHER AI",

            role: "Research and Evidence",

            analysis: researcherAnalysis(topic)

        },

        {

            name: "ENGINEER AI",

            role: "Technical Solutions",

            analysis: engineerAnalysis(topic)

        },

        {

            name: "ETHICS AI",

            role: "Safety and Responsibility",

            analysis: ethicsAnalysis(topic)

        }

    ];


    output.replaceChildren();


    const questionTitle = createElement(

        "p",

        "eyebrow",

        "COUNCIL SESSION"

    );


    const questionText = createElement(

        "p",

        "",

        question

    );

    questionText.style.fontSize = "12px";

    questionText.style.lineHeight = "1.7";

    questionText.style.marginBottom = "16px";


    output.append(questionTitle, questionText);


    const responseContainer = createElement(

        "div",

        "council-response"

    );


    responses.forEach(member => {

        const card = createElement(

            "div",

            "council-member-response"

        );


        const name = createElement(

            "h4",

            "",

            member.name

        );


        const role = createElement(

            "p",

            "",

            member.role

        );

        role.style.fontWeight = "700";

        role.style.marginBottom = "6px";


        const analysis = createElement(

            "p",

            "",

            member.analysis

        );


        card.append(name, role, analysis);

        responseContainer.appendChild(card);

    });


    const summary = createElement(

        "div",

        "council-member-response"

    );


    summary.style.marginTop = "14px";

    summary.style.background = "#edf3ff";


    const summaryTitle = createElement(

        "h4",

        "",

        "COUNCIL SUMMARY"

    );


    const summaryText = createElement(

        "p",

        "",

        createCouncilSummary(topic)

    );


    summary.append(summaryTitle, summaryText);


    const notice = createElement(

        "p",

        "",

        "Demonstration responses generated locally. These are not verified AI opinions."

    );


    notice.style.fontSize = "10px";

    notice.style.color = "#8290a4";

    notice.style.marginTop = "12px";


    output.append(responseContainer, summary, notice);

}


// ==========================================
// 17. AI COUNCIL MAIN CONTROLLER
// ==========================================

function initializeAICouncil() {

    const form = document.getElementById("councilForm");

    const questionInput = document.getElementById("councilQuestion");

    const output = document.getElementById("councilOutput");


    if (!form || !questionInput || !output) {

        console.error("AI Council elements not found.");

        return;

    }


    const submitButton = form.querySelector(
        'button[type="submit"]'
    );


    form.addEventListener("submit", function(event) {

        event.preventDefault();


        const question = questionInput.value.trim();


        if (!question) {

            showMessage(form, "Please enter your question.", "#dc5b5b");

            return;

        }


        // Identify the subject

        const topic = identifyTopic(question);


        // Show processing state

        submitButton.disabled = true;

        submitButton.textContent = "Council is reviewing...";


        output.replaceChildren();


        const loading = createElement(

            "div",

            "empty-council",

            "The four Council members are examining your question..."

        );


        output.appendChild(loading);


        // Simulate a Council session

        setTimeout(() => {

            renderCouncilResults(

                question,

                topic,

                output

            );


            submitButton.disabled = false;

            submitButton.textContent = "Ask AI Council ✧";


            questionInput.value = "";


            console.log("Council session completed:", topic);


        }, 700);


    });

}


// ==========================================
// 18. APPLICATION STATUS
// ==========================================

console.log("--------------------------------");

console.log("TESTIMONY SYSTEM READY");

console.log("Post Management: ACTIVE");

console.log("Like System: ACTIVE");

console.log("Search Engine: ACTIVE");

console.log("AI COUNCIL: DEMONSTRATION MODE");

console.log("Storage: LOCAL STORAGE");

console.log("--------------------------------");
