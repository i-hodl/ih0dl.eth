document.getElementById("configForm").addEventListener("submit", function(event){
    event.preventDefault();

    const apiKey = document.getElementById("apiKey").value;
    const contractAddress = document.getElementById("contractAddress").value;
    const numTokens = document.getElementById("numTokens").value;

    localStorage.setItem("raribleApiKey", apiKey);
    localStorage.setItem("contractAddress", contractAddress);
    localStorage.setItem("numTokens", numTokens);

    alert("Configuration saved!");
});
