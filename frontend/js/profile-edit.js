document.addEventListener('DOMContentLoaded', () => {
  const editBtn = document.getElementById('editBtn');
  const saveBtn = document.getElementById('saveBtn');
  const cancelBtn = document.getElementById('profileCancelBtn');

  // Editable inputs
  const editableInputs = [
    document.getElementById('phone_number'),
    document.getElementById('address'),
    document.getElementById('email'),
    document.getElementById('dob')
  ];

  // Store original values for cancel/reset
  const originalValues = {};

  function setInputsReadOnly(readonly) {
    editableInputs.forEach(input => input.readOnly = readonly);
  }

  function storeOriginalValues() {
    editableInputs.forEach(input => originalValues[input.id] = input.value);
  }

  function revertToOriginalValues() {
    editableInputs.forEach(input => {
      input.value = originalValues[input.id];
    });
  }

  editBtn.addEventListener('click', () => {
    setInputsReadOnly(false);
    storeOriginalValues();
    editBtn.style.display = 'none';
    saveBtn.style.display = 'inline-block';
    cancelBtn.style.display = 'inline-block';
    saveBtn.disabled = true; // disable until change made
  });

  cancelBtn.addEventListener('click', () => {
    revertToOriginalValues();
    setInputsReadOnly(true);
    saveBtn.style.display = 'none';
    cancelBtn.style.display = 'none';
    editBtn.style.display = 'inline-block';
  });

  editableInputs.forEach(input => {
    input.addEventListener('input', () => {
      // Enable save if any value changed
      const changed = editableInputs.some(input => input.value !== originalValues[input.id]);
      saveBtn.disabled = !changed;
    });
  });

  // Replace your entire saveBtn.addEventListener with this
saveBtn.addEventListener('click', async () => {
  const updatedData = {};
  editableInputs.forEach(input => {
    if (input.value !== originalValues[input.id]) {
      updatedData[input.id] = input.value;
    }
  });

  try {
    const token = localStorage.getItem('token');

    const response = await fetch('http://localhost:5000/api/student/update-details', {
      method: 'POST', // or PATCH
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token,
      },
      body: JSON.stringify(updatedData)
    });

    const result = await response.json();

    if (response.ok && result.success) {
      storeOriginalValues();
      setInputsReadOnly(true);
      saveBtn.style.display = 'none';
      cancelBtn.style.display = 'none';
      editBtn.style.display = 'inline-block';
      showSnackbar('Profile updated successfully!'); // Using snackbar
    } else {
      showSnackbar('Update failed: ' + (result.message || 'Unknown error')); // Using snackbar
    }
  } catch (error) {
    showSnackbar('Update error: ' + error.message); // Using snackbar
  }
});
});
